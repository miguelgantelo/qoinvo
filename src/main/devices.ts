import { webContents, type WebContents } from 'electron'
import { safeArea, type Device, type Workspace } from '../shared/workspace'

const WORLD = 'devsync'
const BINDING = '__devsync'
const MUTE_MS = 150

// Runs in an isolated world, so the page can neither see nor call the binding.
const CAPTURE = `(() => {
  const path = (el) => {
    const parts = []
    for (let n = el; n instanceof Element; n = n.parentElement) {
      if (n.id) return ['#' + CSS.escape(n.id), ...parts].join(' > ')
      let i = 1
      for (let s = n.previousElementSibling; s; s = s.previousElementSibling) if (s.localName === n.localName) i++
      parts.unshift(n.localName + ':nth-of-type(' + i + ')')
    }
    return parts.join(' > ')
  }
  const send = (m) => globalThis.${BINDING}(JSON.stringify(m))
  const ratio = (pos, max) => (max > 0 ? pos / max : 0)
  addEventListener('scroll', (e) => {
    if (e.target !== document) return
    const root = document.scrollingElement
    send({ type: 'scroll', x: ratio(scrollX, root.scrollWidth - innerWidth), y: ratio(scrollY, root.scrollHeight - innerHeight) })
  }, { capture: true, passive: true })
  // Ctrl + wheel over a device zooms the simulator, not the page.
  addEventListener('wheel', (e) => {
    if (!e.isTrusted || !e.ctrlKey) return
    e.preventDefault()
    send({ type: 'zoom', in: e.deltaY < 0 })
  }, { capture: true, passive: false })
  addEventListener('click', (e) => e.isTrusted && send({ type: 'click', selector: path(e.target) }), true)
  addEventListener('input', (e) => {
    const t = e.target
    if (!e.isTrusted || t.type === 'password' || t.type === 'file') return
    send({ type: 'input', selector: path(t), value: String(t.value ?? ''), checked: !!t.checked })
  }, true)
})()`

// Replayed events are untrusted, so CAPTURE ignores them and they cannot loop.
const REPLAY = `((m) => {
  if (m.type === 'scroll') {
    const root = document.scrollingElement
    return scrollTo({ left: m.x * (root.scrollWidth - innerWidth), top: m.y * (root.scrollHeight - innerHeight), behavior: 'instant' })
  }
  const el = document.querySelector(m.selector)
  if (!el) return
  if (m.type === 'click') return void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set
  if (el.type === 'checkbox' || el.type === 'radio') el.checked = m.checked
  else if (setter) setter.call(el, m.value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
})`

const NETWORKS = {
  online: { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 },
  // Roughly a slow 3G link: 400 ms latency, 400 kbit/s.
  slow: { offline: false, latency: 400, downloadThroughput: 50_000, uploadThroughput: 50_000 },
  offline: { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }
}

interface Guest {
  deviceId: string
  contents: WebContents
  mutedUntil: number
}

/** Emulation and synchronisation for the device viewports (webview guests). */
export class Devices {
  private guests = new Map<number, Guest>()
  private url = 'about:blank'

  constructor(
    private workspace: Workspace,
    private readonly onNavigate: (url: string) => void
  ) {}

  attach(host: WebContents, deviceId: string, contentsId: number): void {
    const contents = webContents.fromId(contentsId)
    if (!contents || contents.hostWebContents !== host || this.guests.has(contentsId)) return
    const guest: Guest = { deviceId, contents, mutedUntil: 0 }
    this.guests.set(contentsId, guest)
    contents.once('destroyed', () => this.guests.delete(contentsId))
    contents.setWindowOpenHandler(() => ({ action: 'deny' }))
    contents.on('did-navigate', (_e, url) => this.navigated(url))
    contents.on('did-navigate-in-page', (_e, url, isMainFrame) => isMainFrame && this.navigated(url))
    void this.setUp(guest)
  }

  update(workspace: Workspace): void {
    this.workspace = workspace
    for (const guest of this.guests.values()) void this.emulate(guest)
  }

  /** Point every device at the URL of the active tab. */
  follow(url: string): void {
    if (url === this.url) return
    this.url = url
    for (const { contents } of this.guests.values()) this.load(contents)
  }

  contentsFor(deviceId: string): WebContents | undefined {
    return [...this.guests.values()].find((g) => g.deviceId === deviceId)?.contents
  }

  reload(): void {
    for (const { contents } of this.guests.values()) contents.reload()
  }

  private load(contents: WebContents): void {
    if (this.url !== 'about:blank' && contents.getURL() !== this.url) contents.loadURL(this.url).catch(() => {})
  }

  private navigated(url: string): void {
    if (url !== this.url && url !== 'about:blank' && this.workspace.sync.navigation) this.onNavigate(url)
  }

  private async setUp(guest: Guest): Promise<void> {
    const { debugger: cdp } = guest.contents
    try {
      cdp.attach()
      cdp.on('message', (_e, method, params) => {
        if (method !== 'Runtime.bindingCalled' || params.name !== BINDING) return
        const message = JSON.parse(params.payload) as { type: string; in?: boolean }
        if (message.type === 'zoom') guest.contents.hostWebContents?.send('menu', message.in ? 'zoom-in' : 'zoom-out')
        else this.relay(guest, params.payload)
      })
      await cdp.sendCommand('Runtime.enable')
      await cdp.sendCommand('Page.enable')
      await cdp.sendCommand('Network.enable')
      await cdp.sendCommand('Runtime.addBinding', { name: BINDING, executionContextName: WORLD })
      await cdp.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: CAPTURE, worldName: WORLD, runImmediately: true })
      await this.emulate(guest)
      this.load(guest.contents)
    } catch (error) {
      if (!guest.contents.isDestroyed()) console.error('Device setup failed', error)
    }
  }

  private async emulate({ deviceId, contents }: Guest): Promise<void> {
    const device: Device | undefined = this.workspace.devices.find((d) => d.id === deviceId)
    if (!device || !contents.debugger.isAttached()) return
    const send = (method: string, params: object) => contents.debugger.sendCommand(method, params)
    const features = [
      { name: 'prefers-color-scheme', value: device.scheme === 'system' ? '' : device.scheme },
      { name: 'prefers-reduced-motion', value: device.reducedMotion ? 'reduce' : '' }
    ]
    try {
      // The page lives between the island and the home indicator, as in a mobile browser.
      const inset = this.workspace.safeAreas ? safeArea(device) : { top: 0, right: 0, bottom: 0, left: 0 }
      await send('Emulation.setDeviceMetricsOverride', {
        width: device.width - inset.left - inset.right,
        height: device.height - inset.top - inset.bottom,
        deviceScaleFactor: device.dpr,
        mobile: device.mobile
      })
      await send('Emulation.setTouchEmulationEnabled', { enabled: device.mobile, maxTouchPoints: 5 })
      await send('Emulation.setSafeAreaInsetsOverride', { insets: {} }).catch(() => {})
      await send('Emulation.setEmulatedMedia', { features })
      await send('Network.emulateNetworkConditions', NETWORKS[device.network])
    } catch (error) {
      if (!contents.isDestroyed()) console.error('Device emulation failed', error)
    }
  }

  private relay(source: Guest, payload: string): void {
    if (Date.now() < source.mutedUntil) return
    const message = JSON.parse(payload) as { type: 'scroll' | 'click' | 'input' }
    const enabled = message.type === 'scroll' ? this.workspace.sync.scroll : this.workspace.sync.input
    // With one device on screen, replaying would act invisibly (double form submits).
    if (!enabled || !this.workspace.compare) return
    for (const target of this.guests.values()) {
      if (target === source || target.contents.getURL() !== source.contents.getURL()) continue
      // The echo of a replayed scroll must not scroll the source back.
      if (message.type === 'scroll') target.mutedUntil = Date.now() + MUTE_MS
      target.contents.executeJavaScript(`${REPLAY}(${JSON.stringify(message)})`).catch(() => {})
    }
  }
}
