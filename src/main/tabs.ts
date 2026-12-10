import { WebContentsView, session, type BrowserWindow, type WebContents } from 'electron'
import type { Bounds, Tab } from '../shared/ipc'
import { DEFAULT_SEARCH, toURL } from '../shared/url'

interface Entry {
  id: number
  view: WebContentsView
  url: string
  pinned: boolean
  /** In-memory profile: no history, no saved session, everything dropped with the last private tab. */
  private: boolean
  favicon?: string
  error?: string
}

const ABORTED = -3
const PRIVATE_PARTITION = 'qoinvo-private'
const MAX_FAVICON_BYTES = 64 * 1024

/** One sandboxed WebContentsView per tab; only the active one is visible. */
export class Tabs {
  private entries: Entry[] = []
  /** URLs of recently closed tabs, newest last, for "reopen closed tab". */
  private closed: string[] = []
  private bounds: Bounds | null = null
  private nextId = 1
  activeId = 0
  /** Where text that is not an address gets searched; set by the owner from the saved setting. */
  searchTemplate: string = DEFAULT_SEARCH

  constructor(
    private readonly window: BrowserWindow,
    private readonly onChange: () => void,
    private readonly onCreate: (contents: WebContents, isPrivate: boolean) => void = () => {}
  ) {}

  open(url = 'about:blank', isPrivate = false): void {
    // No preload: web pages get no bridge into the app. A partition without "persist:" lives in memory only.
    if (isPrivate) this.lockPrivateSession()
    const view = new WebContentsView({ webPreferences: { sandbox: true, ...(isPrivate && { partition: PRIVATE_PARTITION }) } })
    const entry: Entry = { id: this.nextId++, view, url, pinned: false, private: isPrivate }
    this.entries = [...this.entries, entry]
    this.window.contentView.addChildView(view)
    this.watch(entry, view.webContents)
    this.onCreate(view.webContents, isPrivate)
    this.load(entry, url)
    this.activate(entry.id)
  }

  close(id: number): void {
    const entry = this.entries.find((e) => e.id === id)
    if (!entry) return
    const index = this.entries.indexOf(entry)
    if (entry.url !== 'about:blank' && !entry.private) this.closed = [...this.closed.slice(-9), entry.url]
    this.entries = this.entries.filter((e) => e !== entry)
    this.window.contentView.removeChildView(entry.view)
    entry.view.webContents.close()
    if (!this.entries.some((e) => e.private)) void session.fromPartition(PRIVATE_PARTITION).clearStorageData()
    if (this.entries.length === 0) return this.open()
    if (this.activeId === id) this.activate(this.entries[Math.min(index, this.entries.length - 1)]!.id)
    else this.onChange()
  }

  duplicate(id: number): void {
    const entry = this.entries.find((e) => e.id === id)
    if (entry) this.open(entry.url, entry.private)
  }

  mute(id: number): void {
    const contents = this.entries.find((e) => e.id === id)?.view.webContents
    if (!contents) return
    contents.setAudioMuted(!contents.audioMuted)
    this.onChange()
  }

  /** Pinned tabs stay grouped at the start; they are not closed by "close others". */
  pin(id: number): void {
    const entry = this.entries.find((e) => e.id === id)
    if (!entry) return
    entry.pinned = !entry.pinned
    this.entries = [...this.entries.filter((e) => e.pinned), ...this.entries.filter((e) => !e.pinned)]
    this.onChange()
  }

  closeOthers(id: number): void {
    for (const e of this.entries.filter((e) => e.id !== id && !e.pinned)) this.close(e.id)
  }

  closeRight(id: number): void {
    const index = this.entries.findIndex((e) => e.id === id)
    for (const e of this.entries.slice(index + 1).filter((e) => !e.pinned)) this.close(e.id)
  }

  /** Moves a tab to a position, never across the pinned/unpinned boundary. */
  move(id: number, to: number): void {
    const entry = this.entries.find((e) => e.id === id)
    if (!entry) return
    const rest = this.entries.filter((e) => e !== entry)
    const pinned = rest.filter((e) => e.pinned).length
    const at = entry.pinned ? Math.min(Math.max(to, 0), pinned) : Math.min(Math.max(to, pinned), rest.length)
    this.entries = [...rest.slice(0, at), entry, ...rest.slice(at)]
    this.onChange()
  }

  reopen(): void {
    const url = this.closed.at(-1)
    if (!url) return
    this.closed = this.closed.slice(0, -1)
    this.open(url)
  }

  activate(id: number): void {
    if (!this.entries.some((e) => e.id === id)) return
    this.activeId = id
    this.layout()
    this.onChange()
  }

  cycle(step: 1 | -1): void {
    const index = this.entries.findIndex((e) => e.id === this.activeId)
    this.activate(this.entries.at((index + step) % this.entries.length)!.id)
  }

  navigate(input: string): void {
    const entry = this.active()
    if (entry) this.load(entry, toURL(input, this.searchTemplate))
  }

  get contents(): WebContents | undefined {
    return this.active()?.view.webContents
  }

  setBounds(bounds: Bounds | null): void {
    this.bounds = bounds
    this.layout()
  }

  snapshot(): Tab[] {
    return this.entries.map(({ id, view, url, pinned, error, favicon, private: isPrivate }) => {
      const contents = view.webContents
      return {
        id,
        url,
        pinned,
        private: isPrivate,
        favicon,
        audible: contents.isCurrentlyAudible(),
        muted: contents.audioMuted,
        error,
        title: url === 'about:blank' ? (isPrivate ? 'Pestaña privada' : 'Nueva pestaña') : contents.getTitle() || url,
        loading: contents.isLoading(),
        canGoBack: contents.navigationHistory.canGoBack(),
        canGoForward: contents.navigationHistory.canGoForward()
      }
    })
  }

  private active(): Entry | undefined {
    return this.entries.find((e) => e.id === this.activeId)
  }

  private load(entry: Entry, url: string): void {
    this.update(entry, { url, error: undefined })
    // Failures are reported through did-fail-load.
    entry.view.webContents.loadURL(url).catch(() => {})
  }

  /** Pages may not set up permissions in the private profile, so it denies all of them. */
  private lockPrivateSession(): void {
    const privateSession = session.fromPartition(PRIVATE_PARTITION)
    privateSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
    privateSession.setPermissionCheckHandler(() => false)
  }

  /** The icon comes from the site itself; it is kept as a small data URL so the UI never loads remote images. */
  private async loadFavicon(entry: Entry, contents: WebContents, icons: string[]): Promise<void> {
    const source = icons.find((icon) => /^(https?|data):/.test(icon))
    if (!source) return
    try {
      if (source.startsWith('data:')) return this.update(entry, { favicon: source.length <= MAX_FAVICON_BYTES * 2 ? source : undefined })
      const response = await contents.session.fetch(source)
      const type = response.headers.get('content-type')?.split(';')[0] ?? ''
      const bytes = Buffer.from(await response.arrayBuffer())
      if (response.ok && type.startsWith('image/') && bytes.length <= MAX_FAVICON_BYTES) {
        this.update(entry, { favicon: `data:${type};base64,${bytes.toString('base64')}` })
      }
    } catch {
      // A missing icon only means the tab shows none.
    }
  }

  private update(entry: Entry, patch: Partial<Pick<Entry, 'url' | 'error' | 'favicon'>>): void {
    Object.assign(entry, patch)
    this.layout()
    this.onChange()
  }

  private watch(entry: Entry, contents: WebContents): void {
    const changed = (): void => this.onChange()
    contents.on('did-start-loading', changed)
    contents.on('did-stop-loading', changed)
    contents.on('page-title-updated', changed)
    contents.on('media-started-playing', changed)
    contents.on('media-paused', changed)
    contents.on('page-favicon-updated', (_e, icons) => void this.loadFavicon(entry, contents, icons))
    contents.on('render-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit') this.update(entry, { error: `La pestaña se cerró inesperadamente (${details.reason}). Recárgala para reintentar.` })
    })
    contents.on('did-navigate', (_e, url) => this.update(entry, { url, error: undefined, favicon: undefined }))
    contents.on('did-navigate-in-page', (_e, url, isMainFrame) => {
      if (isMainFrame) this.update(entry, { url })
    })
    contents.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== ABORTED) this.update(entry, { url, error: description })
    })
    contents.on('zoom-changed', (_e, direction) => contents.setZoomLevel(contents.getZoomLevel() + (direction === 'in' ? 0.5 : -0.5)))
    contents.setWindowOpenHandler(({ url }) => {
      // A popup from a private tab stays private; otherwise it would land in the normal profile.
      if (/^https?:/.test(url)) this.open(url, entry.private)
      return { action: 'deny' }
    })
  }

  private layout(): void {
    for (const { id, view, url, error } of this.entries) {
      // Blank and failed tabs are drawn by the app UI underneath.
      const visible = id === this.activeId && !!this.bounds && url !== 'about:blank' && !error
      view.setVisible(visible)
      if (visible) view.setBounds(this.bounds!)
    }
  }
}
