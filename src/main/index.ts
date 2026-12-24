/// <reference types="electron-vite/node" />
import { lookup } from 'node:dns/promises'
import { app, BrowserWindow, clipboard, safeStorage, dialog, ipcMain, Menu, nativeTheme, session, type MenuItemConstructorOptions } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { MenuAction } from '../shared/ipc'
import type { Handlers } from '../shared/services'
import { Ai } from './ai'
import * as diagnostics from './diagnostics'
import * as logs from './monitor'
import { Projects } from './projects'
import { TAB_GROUPS, type Bookmark, type Bounds, type Command, type State, type Theme } from '../shared/ipc'
import { Extensions } from './extensions'
import { Downloads, History } from './browsing'
import icon from '../../build/icon.png?asset'
import { capture } from './capture'
import { DEFAULT_COLORS, validColors, type Colors } from '../shared/colors'
import { ENGINES, allLoopback, externalUrl, isLocalDevHost, searchTemplate, toURL, validTemplate } from '../shared/url'
import { parseWorkspace } from '../shared/workspace'
import { parseRelease } from '../shared/update'
import { Devices } from './devices'
import { Inspector } from './inspector'
import type { InspectRequest } from '../shared/inspect'
import { openStore } from './store'
import { Tabs, type TabHistory } from './tabs'
import { fieldMenu, pageMenu } from './pageMenu'
import { getLanguage, isLanguage, languageFor, setLanguage, tr } from '../shared/i18n'
import { Vault } from './vault'
import { MIN_PASSPHRASE, SYNC_FILE, seal, unseal } from './sync'
import { cleanProfileName, profileFromArgs } from '../shared/profiles'
import { READER_SCRIPT } from '../shared/reader'
import * as devtools from './devtools'
import { isBlocked, toHar } from '../shared/devtools'
import { exportBookmarks, mergeBookmarks, parseBookmarks } from '../shared/bookmarks'

interface Session {
  urls: string[]
  active: number
  pinned?: boolean[]
  groups?: (string | null)[]
  history?: (TabHistory | null)[]
}

// Tests point this at a temp dir so they never touch the real profile.
const profile = profileFromArgs(process.argv)
const baseUserData = app.getPath('userData')
if (process.env['DEVBROWSER_USER_DATA']) app.setPath('userData', process.env['DEVBROWSER_USER_DATA'])
else if (profile) app.setPath('userData', join(baseUserData, 'profiles', profile))
else {
  // The app used to be called devbrowser: keep using that profile until it is migrated.
  const legacy = join(app.getPath('appData'), 'devbrowser')
  if (!existsSync(app.getPath('userData')) && existsSync(legacy)) app.setPath('userData', legacy)
}

// Tabs never get Node, so Electron's "insecure CSP" console warning is noise in the debug panel.
process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = 'true'

// One window: a second launch (VS Code, a shortcut) hands its URL to the running one.
// Search engines treat "qoinvo/x Electron/x" as a bot and serve a challenge that reloads by itself.
// Google sign-in is the opposite: without the Electron token it runs its full Chrome checks and rejects us,
// with it Google serves the lighter flow for embedded browsers. So accounts.google.com sees the real identity.
const ownUserAgent = app.userAgentFallback
app.userAgentFallback = app.userAgentFallback.replace(/\s(qoinvo|Electron)\/\S+/gi, '')

/** ".test" is only a convention: a hostile network can resolve it anywhere, so it must really point here. */
async function trustedDevHost(url: string): Promise<boolean> {
  if (!URL.canParse(url)) return false
  const { hostname } = new URL(url)
  if (!isLocalDevHost(hostname)) return false
  if (!hostname.endsWith('.test')) return true
  return lookup(hostname, { all: true }).then((found) => allLoopback(found.map((f) => f.address)), () => false)
}

const primary = app.requestSingleInstanceLock()
if (!primary) app.quit()

app.whenReady().then(async () => {
  if (!primary) return
  const store = openStore(join(app.getPath('userData'), 'devbrowser.db'))
  let home = store.get('home', 'about:blank')
  nativeTheme.themeSource = store.get<Theme>('theme', 'system')
  // Tests keep Spanish unless they ask otherwise, so their selectors stay stable.
  const savedLanguage = store.get<string | null>('language', null)
  setLanguage(isLanguage(savedLanguage) ? savedLanguage : process.env['DEVBROWSER_USER_DATA'] && !process.env['QOINVO_LANG'] ? 'es' : languageFor(app.getLocale()))
  // Only these permissions are ever asked about (and remembered per origin); everything else is denied.
  const ASKABLE: Record<string, string> = {
    geolocation: 'tu ubicación',
    notifications: 'enviarte notificaciones',
    media: 'usar la cámara o el micrófono',
    'clipboard-read': 'leer el portapapeles',
    fullscreen: 'usar pantalla completa'
  }
  const decisions = store.get<Record<string, boolean>>('permissions', {})
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const what = ASKABLE[permission]
    if (!what || !/^https?:/.test(details.requestingUrl)) return callback(false)
    const key = `${new URL(details.requestingUrl).origin} ${permission}`
    if (key in decisions) return callback(decisions[key]!)
    void dialog
      .showMessageBox(window, {
        type: 'question',
        buttons: [tr('Permitir'), tr('Bloquear')],
        defaultId: 1,
        cancelId: 1,
        message: tr('{host} quiere {what}', { host: new URL(details.requestingUrl).host, what: tr(what) }),
        checkboxLabel: tr('Recordar mi decisión'),
        detail: wc.getURL()
      })
      .then(({ response, checkboxChecked }) => {
        const allow = response === 0
        if (checkboxChecked) {
          decisions[key] = allow
          store.set('permissions', decisions)
        }
        callback(allow)
      })
  })

  // Permission checks (no prompt) only pass for what the user already allowed, plus copying text from a page.
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => {
    if (permission === 'clipboard-sanitized-write') return true
    return ASKABLE[permission] !== undefined && decisions[`${origin.replace(/\/$/, '')} ${permission}`] === true
  })

  // The AppImage launcher adds --no-sandbox when the system forbids user namespaces. Never go on without saying so.
  if (app.isPackaged && process.platform === 'linux' && app.commandLine.hasSwitch('no-sandbox') && !process.env['DEVBROWSER_USER_DATA']) {
    const { response } = await dialog.showMessageBox({
      type: 'warning',
      buttons: [tr('Salir'), tr('Abrir sin aislamiento')],
      defaultId: 0,
      cancelId: 0,
      message: tr('Este sistema no permite aislar las páginas web'),
      detail: tr('Sin aislamiento, una página maliciosa podría acceder a tus archivos. Usa la descarga .tar.gz o permite los espacios de nombres de usuario.')
    })
    if (response === 0) return app.quit()
  }

  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 720,
    minHeight: 480,
    autoHideMenuBar: true,
    icon,
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true, webviewTag: true }
  })
  // Device viewports are webviews: force them to be as locked down as tabs.
  window.webContents.on('will-attach-webview', (event, preferences, params) => {
    delete preferences.preload
    Object.assign(preferences, { sandbox: true, contextIsolation: true, nodeIntegration: false })
    if (!/^(https?:|file:|about:blank$)/.test(params['src'] ?? '')) event.preventDefault()
  })
  let workspace = parseWorkspace(store.get<unknown>('workspace', null))
  const devices = new Devices(workspace, (url) => tabs.navigate(url))
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())

  let restoring = true
  const history = new History(store)
  // What the user typed in the address bar (not where it led), newest first; feeds the suggestions.
  const typed_ = store.get<string[]>('typed', [])
  const downloads = new Downloads(session.defaultSession, () => publish())
  let found = ''
  // Zoom level per site, kept between runs; sites without an entry use the default.
  let zoomLevels = store.get<Record<string, number>>('zoom', {})
  const siteOf = (url: string): string | null => (/^https?:/.test(url) && URL.canParse(url) ? new URL(url).origin : null)
  const rememberZoom = (contents: Electron.WebContents | undefined): void => {
    const site = contents && siteOf(contents.getURL())
    // A private tab must leave no trace of the sites it visited.
    if (!contents || !site || contents.session !== session.defaultSession) return
    const { [site]: _old, ...rest } = zoomLevels
    zoomLevels = contents.getZoomLevel() ? { ...rest, [site]: contents.getZoomLevel() } : rest
    store.set('zoom', zoomLevels)
  }
  window.webContents.on('context-menu', (_event, params) => fieldMenu(params))
  const tabs = new Tabs(window, () => publish(), (contents, isPrivate) => {
    logs.monitor(contents)
    contents.on('context-menu', (_event, params) => pageMenu(contents, params, {
      open: (url) => tabs.open(url, isPrivate),
      openPrivate: (url) => tabs.open(url, true),
      searchUrl: (text) => tabs.searchTemplate.replace('%s', encodeURIComponent(text))
    }))
    const visit = () => history.add(contents.getURL(), contents.getTitle())
    contents.on('zoom-changed', () => rememberZoom(contents))
    contents.on('dom-ready', () => {
      const level = zoomLevels[siteOf(contents.getURL()) ?? '']
      if (level !== undefined && contents.getZoomLevel() !== level) contents.setZoomLevel(level)
    })
    if (!isPrivate) {
      contents.on('did-finish-load', visit)
      contents.on('did-navigate-in-page', visit)
      contents.on('page-title-updated', visit)
    }
    contents.on('found-in-page', (_e, result) => {
      found = `${result.activeMatchOrdinal}/${result.matches}`
      publish()
    })
  })
  let bookmarks = store.get<Bookmark[]>('bookmarks', [])
  // Ad and tracker blocking: third-party requests to a short list of ad hosts are cancelled.
  const vault = new Vault(store, {
    available: () => safeStorage.isEncryptionAvailable(),
    encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
    decrypt: (data) => safeStorage.decryptString(Buffer.from(data, 'base64'))
  })
  /** Puts a secret on the clipboard and empties it after 30 s, unless something else was copied since. */
  const copySecret = (text: string): void => {
    clipboard.writeText(text)
    setTimeout(() => void Promise.resolve(clipboard.readText()).then((now) => now === text && clipboard.clear()), 30_000).unref()
  }
  let blockerOn = store.get('blocker', false)
  let blocked = 0
  const guard = (ses: Electron.Session): void =>
    ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      const cancel = blockerOn && isBlocked(details.url, details.webContents?.getURL() ?? details.referrer, details.resourceType)
      if (cancel) blocked++
      callback({ cancel })
    })
  const signIn = (ses: Electron.Session): void =>
    ses.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*'] }, (details, callback) =>
      callback({ requestHeaders: { ...details.requestHeaders, 'User-Agent': ownUserAgent } })
    )
  guard(session.defaultSession)
  signIn(session.defaultSession)
  // Dev servers often use a self-signed certificate; accept those only for hosts that mean this machine.
  app.on('certificate-error', (event, _contents, url, _error, _certificate, callback) => {
    event.preventDefault()
    void trustedDevHost(url).then(callback)
  })
  app.on('session-created', (ses) => {
    guard(ses)
    signIn(ses)
  })
  let engine = store.get('engine', 'duckduckgo')
  // Profiles that already saved an engine skip the first-run picker; so do tests, unless QOINVO_FIRST_RUN forces it.
  let engineChosen = store.get(
    'engineChosen',
    store.get<string | null>('engine', null) !== null || (!!process.env['DEVBROWSER_USER_DATA'] && !process.env['QOINVO_FIRST_RUN'])
  )
  let customEngine = store.get('customEngine', '')
  let colors = store.get<Colors>('colors', DEFAULT_COLORS)
  tabs.searchTemplate = searchTemplate(engine, customEngine)
  const state = (): State => ({
    tabs: tabs.snapshot(),
    activeId: tabs.activeId,
    theme: nativeTheme.themeSource,
    language: getLanguage(),
    home,
    engine,
    customEngine,
    colors,
    engineChosen,
    bookmarks,
    downloads: downloads.list(),
    found
  })
  const extensions = new Extensions(session.defaultSession, store, join(app.getPath('userData'), 'extensions'))

  function publish(): void {
    if (restoring || window.isDestroyed()) return
    const next = state()
    const kept = next.tabs.filter((t) => !t.private)
    store.set('session', {
      urls: kept.map((t) => t.url),
      active: Math.max(0, kept.findIndex((t) => t.id === next.activeId)),
      pinned: kept.map((t) => t.pinned),
      groups: kept.map((t) => t.group ?? null),
      history: tabs.histories()
    } satisfies Session)
    window.webContents.send('state', next)
    devices.follow(next.tabs.find((t) => t.id === next.activeId)?.url ?? 'about:blank')
  }

  const focusAddress = (): void => {
    window.webContents.focus()
    window.webContents.send('focus-address')
  }

  const newTab = (): void => {
    tabs.open()
    focusAddress()
  }

  const openFile = (): void => {
    void dialog.showOpenDialog(window, { properties: ['openFile'] }).then(({ filePaths }) => {
      if (filePaths[0]) tabs.open(pathToFileURL(filePaths[0]).href)
    })
  }

  function run(command: Command): void {
    const contents = tabs.contents
    switch (command.type) {
      case 'new': return newTab()
      case 'close': return tabs.close(command.id)
      case 'activate': return tabs.activate(command.id)
      case 'navigate': {
        const typed = String(command.input).trim()
        if (typed && !tabs.activeIsPrivate()) {
          typed_.splice(0, typed_.length, typed, ...typed_.filter((t) => t !== typed).slice(0, 49))
          store.set('typed', typed_)
        }
        return tabs.navigate(command.input)
      }
      case 'home': return tabs.navigate(home)
      case 'back': return contents?.navigationHistory.goBack()
      case 'forward': return contents?.navigationHistory.goForward()
      case 'reload':
        devices.reload()
        return contents?.reload()
      case 'stop': return contents?.stop()
      case 'devtools': {
        // In the simulator the page worth debugging is the device on screen, not the hidden tab behind it.
        const shown = workspace.mode === 'devices' && !workspace.compare ? (workspace.devices.find((d) => d.id === workspace.focusedId) ?? workspace.devices[0])?.id : undefined
        return (shown ? devices.contentsFor(shown) : contents)?.toggleDevTools()
      }
      case 'bookmark': {
        const tab = tabs.snapshot().find((t) => t.id === tabs.activeId)
        if (!tab || tab.url === 'about:blank') return
        const rest = bookmarks.filter((b) => b.url !== tab.url)
        bookmarks = rest.length < bookmarks.length ? rest : [...bookmarks, { url: tab.url, title: tab.title }]
        store.set('bookmarks', bookmarks)
        return publish()
      }
      case 'setColors':
        if (!validColors(command.colors)) return
        colors = { accent: command.colors.accent, highlight: command.colors.highlight }
        store.set('colors', colors)
        return publish()
      case 'language':
        if (!isLanguage(command.language)) return
        setLanguage(command.language)
        store.set('language', command.language)
        buildMenu()
        return publish()
      case 'theme':
        if (!['system', 'light', 'dark'].includes(command.theme)) return
        nativeTheme.themeSource = command.theme
        store.set('theme', command.theme)
        return publish()
      case 'setEngine': {
        const id = String(command.id)
        const custom = String(command.custom).trim()
        if (id === 'custom' ? !validTemplate(custom) : !ENGINES.some((e) => e.id === id)) return
        engine = id
        customEngine = custom
        engineChosen = true
        tabs.searchTemplate = searchTemplate(engine, customEngine)
        store.set('engineChosen', true)
        store.set('engine', engine)
        store.set('customEngine', customEngine)
        return publish()
      }
      case 'setHome':
        home = toURL(String(command.input), tabs.searchTemplate)
        store.set('home', home)
        return publish()
      case 'find':
        if (command.text) contents?.findInPage(String(command.text), { forward: !!command.forward, findNext: !!command.first })
        else run({ type: 'findStop' })
        return
      case 'findStop':
        contents?.stopFindInPage('clearSelection')
        found = ''
        return publish()
      case 'showDownload': return downloads.show(command.id)
      case 'download':
        downloads.control(command.id, command.action)
        return publish()
      case 'clearDownloads':
        downloads.clear()
        return publish()
      case 'clearHistory':
        typed_.length = 0
        store.set('typed', typed_)
        return history.clear()
      case 'removeHistory': return history.remove(String(command.url))
      case 'removeBookmark':
        bookmarks = bookmarks.filter((b) => b.url !== command.url)
        store.set('bookmarks', bookmarks)
        return publish()
      case 'newPrivate': return tabs.open('about:blank', true)
      case 'mute': return tabs.mute(command.id)
      case 'pin': return tabs.pin(command.id)
      case 'duplicate': return tabs.duplicate(command.id)
      case 'group': return tabs.group(command.id, String(command.group))
      case 'closeOthers': return tabs.closeOthers(command.id)
      case 'closeRight': return tabs.closeRight(command.id)
      case 'moveTab': return tabs.move(command.id, Number(command.to))
      case 'tabMenu': {
        const info = tabs.snapshot().find((t) => t.id === command.id)
        const pinned = info?.pinned
        const muted = info?.muted
        const id = command.id
        return Menu.buildFromTemplate([
          { label: tr('Duplicar pestaña'), click: () => run({ type: 'duplicate', id }) },
          { label: pinned ? tr('Desfijar pestaña') : tr('Fijar pestaña'), click: () => run({ type: 'pin', id }) },
          { label: muted ? tr('Activar sonido') : tr('Silenciar pestaña'), click: () => run({ type: 'mute', id }) },
          {
            label: tr('Grupo'),
            submenu: [
              ...Object.entries(TAB_GROUPS).map(([key, { name }]) => ({
                label: tr(name),
                type: 'radio' as const,
                checked: info?.group === key,
                click: () => run({ type: 'group', id, group: key })
              })),
              { type: 'separator' as const },
              { label: tr('Sin grupo'), click: () => run({ type: 'group', id, group: '' }) }
            ]
          },
          { type: 'separator' },
          { label: tr('Cerrar pestañas a la derecha'), click: () => run({ type: 'closeRight', id }) },
          { label: tr('Cerrar las demás'), click: () => run({ type: 'closeOthers', id }) },
          { label: tr('Cerrar pestaña'), click: () => run({ type: 'close', id }) }
        ]).popup()
      }
      case 'clearData': {
        history.clear()
        typed_.splice(0)
        store.set('typed', typed_)
        zoomLevels = {}
        store.set('zoom', zoomLevels)
        for (const key of Object.keys(decisions)) delete decisions[key]
        store.set('permissions', decisions)
        tabs.forget()
        publish()
        return void Promise.all([session.defaultSession.clearStorageData(), session.defaultSession.clearCache()])
      }
      case 'clearCache':
        return void contents?.session.clearCache().then(() => contents.reloadIgnoringCache())
      case 'reopen': return tabs.reopen()
      case 'print': return contents?.print()
      case 'pdf': {
        if (!contents || contents.getURL() === 'about:blank') return
        void contents.printToPDF({ printBackground: true }).then(async (pdf) => {
          const { filePath } = await dialog.showSaveDialog(window, { defaultPath: 'pagina.pdf' })
          if (filePath) writeFileSync(filePath, pdf)
        })
        return
      }
      case 'reader': {
        if (contents && /^https?:/.test(contents.getURL())) void contents.executeJavaScript(READER_SCRIPT)
        return
      }
      case 'copyUrl': {
        const url = contents?.getURL()
        if (url && url !== 'about:blank') clipboard.writeText(url)
        return
      }
      case 'viewSource': {
        const url = contents?.getURL() ?? ''
        if (/^(https?|file):/.test(url)) tabs.open(`view-source:${url}`)
        return
      }
      case 'savePage': {
        if (!contents || !/^(https?|file):/.test(contents.getURL())) return
        void dialog.showSaveDialog(window, { defaultPath: 'pagina.html' }).then(async ({ filePath }) => {
          if (filePath) await contents.savePage(filePath, 'HTMLComplete')
        })
        return
      }
    }
  }

  // Only the app UI may drive the browser.
  const fromUI = (sender: Electron.WebContents): boolean => sender === window.webContents
  ipcMain.handle('get-state', (e) => (fromUI(e.sender) ? state() : null))
  ipcMain.on('command', (e, command: Command) => fromUI(e.sender) && run(command))
  ipcMain.on('bounds', (e, bounds: Bounds | null) => fromUI(e.sender) && tabs.setBounds(bounds))

  ipcMain.handle('get-workspace', (e) => (fromUI(e.sender) ? workspace : null))
  ipcMain.on('workspace', (e, value: unknown) => {
    if (!fromUI(e.sender)) return
    workspace = parseWorkspace(value)
    store.set('workspace', workspace)
    devices.update(workspace)
  })
  ipcMain.on('attach-device', (e, deviceId: unknown, contentsId: unknown) => {
    if (fromUI(e.sender)) devices.attach(window.webContents, String(deviceId), Number(contentsId))
  })

  const inspector = new Inspector((event) => window.isDestroyed() || window.webContents.send('inspect-event', event))
  ipcMain.handle('inspect', (e, request: InspectRequest) => {
    if (!fromUI(e.sender)) return null
    return inspector.handle(request, (deviceId) => (deviceId === null ? tabs.contents : devices.contentsFor(deviceId)))
  })

  const projects = new Projects(store)
  const ai = new Ai(store)
  app.on('will-quit', () => projects.stop())
  const page = () => {
    if (!tabs.contents || tabs.contents.getURL() === 'about:blank') throw new Error(tr('Abre una página primero'))
    return tabs.contents
  }
  const handlers: Handlers = {
    extensions: () => extensions.list(),
    chromeExtensions: () => extensions.installed(),
    importExtension: (key) => extensions.import(key),
    addExtensionFolder: async () => {
      const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
      if (filePaths[0]) await extensions.addFolder(filePaths[0])
    },
    removeExtension: (key) => extensions.remove(key),
    openExtension: (key) => tabs.open(extensions.pageUrl(key)),
    projects: projects.list,
    pickProject: async () => {
      const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
      return filePaths[0] ? projects.open(filePaths[0]) : null
    },
    openProject: (path) => projects.open(path),
    saveProject: (project) => projects.save(project),
    closeProject: () => projects.close(),
    listFiles: () => projects.listFiles(),
    readFile: (file) => projects.read(file),
    startCommand: (command) => projects.start(command),
    stopCommand: () => projects.stop(),
    sendInput: (line) => projects.input(line),
    commandOutput: projects.commandOutput,
    gitStatus: () => projects.gitStatus(),
    gitDiff: (file) => projects.gitDiff(file),
    gitCommit: (files, message) => projects.gitCommit(files, message),
    previewCssEdit: (source, edit) => projects.previewCssEdit(source, edit),
    previewReplace: (file, search, replace) => projects.previewReplace(file, search, replace),
    applyEdit: (preview) => projects.apply(preview),
    consoleEntries: () => logs.consoleEntries(tabs.contents),
    clearConsole: () => logs.clear(tabs.contents, 'console'),
    networkEntries: () => logs.networkEntries(tabs.contents),
    clearNetwork: () => logs.clear(tabs.contents, 'network'),
    responseBody: (id) => logs.responseBody(tabs.contents, id),
    exportHar: async () => {
      const { filePath } = await dialog.showSaveDialog(window, { defaultPath: 'red.har' })
      if (!filePath) return false
      writeFileSync(filePath, toHar(logs.networkEntries(tabs.contents), app.getVersion()), 'utf8')
      return true
    },
    evaluate: (expression) => devtools.evaluate(page(), expression),
    emulation: () => devtools.emulationOf(tabs.contents),
    setEmulation: (emulation) => devtools.emulate(page(), emulation),
    storage: () => devtools.storageOf(page()),
    setStorage: (kind, key, value) => devtools.setStorage(page(), kind, key, value),
    removeStorage: (kind, key) => devtools.removeStorage(page(), kind, key),
    removeCookie: (name, domain, path) => devtools.removeCookie(page(), name, domain, path),
    clearSiteData: () => devtools.clearSiteData(page()),
    debuggerState: () => devtools.debugState(tabs.contents),
    setDebugger: (exceptions) => devtools.setDebugger(page(), exceptions),
    debugScripts: () => devtools.debugScripts(tabs.contents),
    scriptSource: (url) => devtools.scriptSource(page(), String(url)),
    addBreakpoint: (url, line) => devtools.addBreakpoint(page(), String(url), Number(line)),
    removeBreakpoint: (id) => devtools.removeBreakpoint(page(), String(id)),
    stepDebugger: (step) => devtools.stepDebugger(page(), step),
    mocks: () => devtools.mocksOf(tabs.contents),
    setMocks: (rules) => devtools.setMocks(page(), rules),
    profiling: () => devtools.profileState(tabs.contents),
    startProfile: () => devtools.startProfile(page()),
    stopProfile: () => devtools.stopProfile(page()),
    saveProfile: async () => {
      const json = devtools.lastProfileJson()
      const { filePath } = await dialog.showSaveDialog(window, { defaultPath: 'perfil.cpuprofile' })
      if (!filePath) return false
      writeFileSync(filePath, json, 'utf8')
      return true
    },
    passwords: () => ({ available: vault.available(), items: vault.list() }),
    savePassword: (site, username, password) => vault.save(String(site), String(username), String(password)),
    copyPassword: (id) => copySecret(vault.password(String(id))),
    copyUsername: (id) => clipboard.writeText(vault.username(String(id))),
    removePassword: (id) => vault.remove(String(id)),
    profiles: () => ({
      current: profile ?? '',
      all: existsSync(join(baseUserData, 'profiles')) ? readdirSync(join(baseUserData, 'profiles')).filter((n) => cleanProfileName(n) === n) : []
    }),
    openProfile: (name) => {
      const clean = cleanProfileName(String(name))
      if (!clean) throw new Error(tr('Usa solo letras, números, guiones y guiones bajos (máximo 32)'))
      const args = [...(app.isPackaged ? [] : [app.getAppPath()]), `--profile=${clean}`]
      spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref()
    },
    blocker: () => ({ enabled: blockerOn, blocked }),
    setBlocker: (enabled) => {
      blockerOn = !!enabled
      store.set('blocker', blockerOn)
    },
    responsiveCheck: () => diagnostics.responsiveCheck(page()),
    widthSweep: (widths) => diagnostics.widthSweep(page(), widths),
    accessibilityCheck: () => diagnostics.accessibilityCheck(page()),
    unusedCss: () => diagnostics.unusedCss(page()),
    performanceReport: () => diagnostics.performanceReport(page()),
    aiSettings: () => ai.settings(),
    saveAiSettings: (settings, key) => ai.save(settings, key),
    askAi: (prompt) => ai.ask(prompt),
    history: () => history.list(),
    typedQueries: () => [...typed_],
    capture: (deviceId, fullPage) => capture(deviceId === null ? page() : devices.contentsFor(String(deviceId)), !!fullPage),
    saveFile: async (name, content, base64) => {
      const { filePath } = await dialog.showSaveDialog(window, { defaultPath: name })
      if (!filePath) return false
      writeFileSync(filePath, content, base64 ? 'base64' : 'utf8')
      return true
    },
    importBookmarks: async () => {
      const { filePaths } = await dialog.showOpenDialog(window, {
        filters: [{ name: 'Marcadores (HTML)', extensions: ['html', 'htm'] }],
        properties: ['openFile']
      })
      if (!filePaths[0]) return 0
      const merged = mergeBookmarks(bookmarks, parseBookmarks(readFileSync(filePaths[0], 'utf8')))
      const added = merged.length - bookmarks.length
      bookmarks = merged
      store.set('bookmarks', bookmarks)
      publish()
      return added
    },
    exportBookmarks: async () => {
      const { filePath } = await dialog.showSaveDialog(window, { defaultPath: 'marcadores.html' })
      if (!filePath) return false
      writeFileSync(filePath, exportBookmarks(bookmarks), 'utf8')
      return true
    },
    syncFolder: () => store.get('syncDir', ''),
    chooseSyncFolder: async () => {
      const { filePaths } = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] })
      if (filePaths[0]) store.set('syncDir', filePaths[0])
      return store.get('syncDir', '')
    },
    syncBookmarks: (passphrase) => {
      const dir = store.get('syncDir', '')
      if (!dir) throw new Error(tr('Elige una carpeta primero'))
      if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) throw new Error(tr('Usa una frase de al menos {n} caracteres', { n: MIN_PASSPHRASE }))
      const file = join(dir, SYNC_FILE)
      const merged = existsSync(file) ? mergeBookmarks(bookmarks, unseal(readFileSync(file, 'utf8'), passphrase)) : bookmarks
      writeFileSync(file, seal(merged, passphrase), 'utf8')
      const added = merged.length - bookmarks.length
      bookmarks = merged
      store.set('bookmarks', bookmarks)
      publish()
      return added
    },
    copyText: (text) => clipboard.writeText(text),
    checkUpdate: async () => {
      const page = 'https://github.com/miguelgantelo/qoinvo/releases'
      const response = await fetch('https://api.github.com/repos/miguelgantelo/qoinvo/releases/latest', {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'qoinvo' },
        signal: AbortSignal.timeout(10_000)
      })
      if (response.status === 404) return parseRelease(null, app.getVersion(), page)
      if (!response.ok) throw new Error(tr('GitHub respondió {status}', { status: response.status }))
      return parseRelease(await response.json(), app.getVersion(), page)
    }
  }
  ipcMain.handle('call', (e, method: string, args: unknown[]) => {
    if (!fromUI(e.sender) || !Object.hasOwn(handlers, method)) throw new Error(tr('No permitido'))
    return (handlers[method as keyof Handlers] as (...a: unknown[]) => unknown)(...args)
  })
  const menu = (action: MenuAction) => () => {
    window.webContents.focus()
    window.webContents.send('menu', action)
  }
  /** Zooms the simulator when it is showing, the page otherwise. */
  const zoom = (action: MenuAction, step: number): void => {
    if (workspace.mode === 'devices') return menu(action)()
    tabs.contents?.setZoomLevel(step ? tabs.contents.getZoomLevel() + step : 0)
    rememberZoom(tabs.contents)
  }

  const item = (label: string, accelerator: string, click: () => void): MenuItemConstructorOptions => ({
    label: tr(label),
    accelerator,
    click
  })
  // Menu accelerators work even while a web page has keyboard focus.
  const buildMenu = (): void =>
    Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: tr('Navegador'),
        submenu: [
          item('Nueva pestaña', 'CmdOrCtrl+T', newTab),
          item('Nueva pestaña privada', 'CmdOrCtrl+Shift+N', () => run({ type: 'newPrivate' })),
          item('Cerrar pestaña', 'CmdOrCtrl+W', () => tabs.close(tabs.activeId)),
          item('Reabrir pestaña cerrada', 'CmdOrCtrl+Shift+T', () => tabs.reopen()),
          item('Historial', 'CmdOrCtrl+H', () => window.webContents.send('menu', 'history')),
          item('Descargas', 'CmdOrCtrl+J', () => window.webContents.send('menu', 'downloads')),
          item('Marcadores', 'CmdOrCtrl+Shift+O', () => window.webContents.send('menu', 'bookmarks')),
          item('Añadir a marcadores', 'CmdOrCtrl+D', () => run({ type: 'bookmark' })),
          item('Borrar datos de navegación', 'CmdOrCtrl+Shift+Delete', () => run({ type: 'clearData' })),
          item('Imprimir', 'CmdOrCtrl+P', () => run({ type: 'print' })),
          item('Guardar como PDF…', 'CmdOrCtrl+Shift+P', () => run({ type: 'pdf' })),
          item('Modo lectura', 'CmdOrCtrl+Alt+R', () => run({ type: 'reader' })),
          item('Copiar dirección de la página', 'CmdOrCtrl+Shift+L', () => run({ type: 'copyUrl' })),
          item('Guardar página como…', 'CmdOrCtrl+S', () => run({ type: 'savePage' })),
          item('Ver código fuente', 'CmdOrCtrl+U', () => run({ type: 'viewSource' })),
          { role: 'togglefullscreen', label: tr('Pantalla completa') },
          item('Pestaña siguiente', 'Ctrl+Tab', () => tabs.cycle(1)),
          item('Pestaña anterior', 'Ctrl+Shift+Tab', () => tabs.cycle(-1)),
          item('Ir a la barra de direcciones', 'CmdOrCtrl+L', focusAddress),
          item('Recargar', 'CmdOrCtrl+R', () => run({ type: 'reload' })),
          item('Recargar', 'F5', () => run({ type: 'reload' })),
          item('Recargar sin caché', 'CmdOrCtrl+Shift+R', () => tabs.contents?.reloadIgnoringCache()),
          item('Abrir archivo…', 'CmdOrCtrl+O', openFile),
          item('Pestaña siguiente', 'CmdOrCtrl+PageDown', () => tabs.cycle(1)),
          item('Pestaña anterior', 'CmdOrCtrl+PageUp', () => tabs.cycle(-1)),
          // Ctrl+1…8 pick that tab, Ctrl+9 the last one, as in other browsers.
          ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ label: `${n}`, accelerator: `CmdOrCtrl+${n}`, visible: false, click: () => tabs.activateAt(n === 9 ? -1 : n - 1) })),
          item('Atrás', 'Alt+Left', () => run({ type: 'back' })),
          item('Adelante', 'Alt+Right', () => run({ type: 'forward' })),
          item('DevTools de la página', 'F12', () => run({ type: 'devtools' })),
          item('Buscar en la página', 'CmdOrCtrl+F', menu('find')),
          item('Paleta de órdenes', 'CmdOrCtrl+K', menu('palette')),
          item('Inspeccionar elementos', 'CmdOrCtrl+Shift+C', menu('inspect')),
          item('Panel de depuración', 'CmdOrCtrl+Shift+J', menu('debug')),
          item('Acercar', 'CmdOrCtrl+Plus', () => zoom('zoom-in', 0.5)),
          item('Alejar', 'CmdOrCtrl+-', () => zoom('zoom-out', -0.5)),
          item('Tamaño real', 'CmdOrCtrl+0', () => zoom('zoom-reset', 0)),
          { role: 'quit', label: tr('Salir') }
        ]
      },
      { role: 'editMenu', label: tr('Editar') }
    ])
  )
  buildMenu()

  // Before any page loads, so content scripts apply to restored tabs.
  await extensions.loadAll()
  const saved = store.get<Session>('session', { urls: [], active: 0 })
  const urls = saved.urls.length ? saved.urls : [home]
  urls.forEach((url, i) => tabs.open(url, false, saved.history?.[i] ?? undefined))
  saved.groups?.forEach((group, i) => group && tabs.group(tabs.snapshot()[i]!.id, group))
  saved.pinned?.forEach((pinned, i) => pinned && tabs.pin(tabs.snapshot()[i]!.id))
  const restored = tabs.snapshot()[saved.active]
  if (restored) tabs.activate(restored.id)
  const launchUrl = externalUrl(process.argv)
  if (launchUrl) tabs.open(launchUrl)
  restoring = false
  publish()
  app.on('second-instance', (_event, argv) => {
    const url = externalUrl(argv)
    if (url) tabs.open(url)
    if (window.isMinimized()) window.restore()
    window.focus()
  })

  const devServer = process.env['ELECTRON_RENDERER_URL']
  if (devServer) void window.loadURL(devServer)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
})

app.on('window-all-closed', () => app.quit())
