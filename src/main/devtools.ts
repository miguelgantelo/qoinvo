import type { WebContents } from 'electron'
import { NO_EMULATION, parseEmulation, THROTTLE, type CookieRow, type Emulation, type StorageDump } from '../shared/devtools'

const applied = new WeakMap<WebContents, Emulation>()

export const emulationOf = (contents?: WebContents): Emulation => (contents && applied.get(contents)) || NO_EMULATION

/** Applies the tweaks through the debugger, so they affect the tab exactly like DevTools would. */
export async function emulate(contents: WebContents, value: unknown): Promise<Emulation> {
  const em = parseEmulation(value)
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  const send = (method: string, params?: object) => cdp.sendCommand(method, params)
  const net = THROTTLE[em.throttle]
  const features = [
    ...(em.colorScheme ? [{ name: 'prefers-color-scheme', value: em.colorScheme }] : []),
    ...(em.reducedMotion ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [])
  ]
  await Promise.all([
    send('Emulation.setUserAgentOverride', { userAgent: em.userAgent || contents.getUserAgent() }),
    send('Emulation.setEmulatedVisionDeficiency', { type: em.vision }),
    send('Emulation.setEmulatedMedia', { media: em.printMedia ? 'print' : '', features }),
    send('Emulation.setScriptExecutionDisabled', { value: em.noScript }),
    send('Network.setCacheDisabled', { cacheDisabled: em.cacheOff }),
    send('Network.emulateNetworkConditions', { offline: false, latency: net.latency, downloadThroughput: net.down, uploadThroughput: net.up })
  ])
  applied.set(contents, em)
  return em
}

const pageUrl = (contents: WebContents): string => {
  const url = contents.getURL()
  if (!/^https?:/.test(url)) throw new Error('El almacenamiento solo está disponible en páginas http(s)')
  return url
}

const readStorage = (contents: WebContents): Promise<Pick<StorageDump, 'local' | 'session'>> =>
  contents
    .executeJavaScript(`(() => {
      const read = (s) => { try { return Object.keys(s).map((k) => [k, s.getItem(k)]) } catch { return [] } }
      return { local: read(localStorage), session: read(sessionStorage) }
    })()`)
    .catch(() => ({ local: [], session: [] }))

export async function storageOf(contents: WebContents): Promise<StorageDump> {
  const url = pageUrl(contents)
  const cookies: CookieRow[] = (await contents.session.cookies.get({ url })).map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain ?? '',
    path: c.path ?? '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    expires: Math.round(c.expirationDate ?? 0)
  }))
  return { cookies, ...(await readStorage(contents)) }
}

const area = (kind: string): string => {
  if (kind !== 'local' && kind !== 'session') throw new Error('Tipo de almacenamiento desconocido')
  return kind === 'local' ? 'localStorage' : 'sessionStorage'
}

export async function setStorage(contents: WebContents, kind: string, key: string, value: string): Promise<void> {
  pageUrl(contents)
  await contents.executeJavaScript(`${area(kind)}.setItem(${JSON.stringify(String(key))}, ${JSON.stringify(String(value))})`)
}

export async function removeStorage(contents: WebContents, kind: string, key: string): Promise<void> {
  pageUrl(contents)
  await contents.executeJavaScript(`${area(kind)}.removeItem(${JSON.stringify(String(key))})`)
}

export async function removeCookie(contents: WebContents, name: string, domain: string, path: string): Promise<void> {
  const url = new URL(pageUrl(contents))
  // The cookie's own domain may be a parent of the page's host; remove() needs a URL it matches.
  const host = String(domain).replace(/^\./, '') || url.hostname
  await contents.session.cookies.remove(`${url.protocol}//${host}${path || '/'}`, String(name))
}

export async function clearSiteData(contents: WebContents): Promise<void> {
  const origin = new URL(pageUrl(contents)).origin
  await contents.session.clearStorageData({ origin })
  await contents.session.clearCache()
}

/** Runs one line of JavaScript in the page like the DevTools console does, and says what came back. */
export async function evaluate(contents: WebContents, expression: string): Promise<string> {
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  const reply = await cdp.sendCommand('Runtime.evaluate', {
    expression: String(expression),
    awaitPromise: true,
    replMode: true,
    includeCommandLineAPI: true,
    userGesture: true,
    generatePreview: true
  })
  if (reply.exceptionDetails) return `Error: ${reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text}`
  const result = reply.result
  if (result.type === 'undefined') return 'undefined'
  if (result.objectId && result.subtype !== 'node' && result.type === 'object') {
    try {
      const json = await cdp.sendCommand('Runtime.callFunctionOn', {
        objectId: result.objectId,
        functionDeclaration: 'function () { return JSON.stringify(this, null, 2) }',
        returnByValue: true
      })
      if (typeof json.result?.value === 'string') return json.result.value.slice(0, 20_000)
    } catch {
      // Not serialisable (cycles, host objects): the description below still says what it is.
    }
  }
  if ('value' in result) return typeof result.value === 'string' ? JSON.stringify(result.value) : String(result.value)
  return result.description ?? result.type
}
