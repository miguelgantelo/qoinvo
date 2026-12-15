import type { CssEdit } from './source'
import type { DebugState, DebugStep, HotFunction, MockRule, Emulation, StorageDump } from './devtools'
import type { UpdateInfo } from './update'

export interface Project {
  path: string
  url: string
  command: string
}

export interface ConsoleEntry {
  level: 'error' | 'warning' | 'info' | 'log' | 'debug'
  text: string
  source: string
  time: number
}

export interface NetworkEntry {
  id: string
  method: string
  url: string
  type: string
  status: number
  failed: string
  start: number
  duration: number
  size: number
  requestHeaders: Record<string, string>
  responseHeaders: Record<string, string>
  postData: string
}

export interface Issue {
  kind: string
  severity: 'error' | 'warning'
  selector: string
  message: string
}

export interface WidthReport {
  width: number
  issues: Issue[]
  hidden: string[]
}

export interface Performance {
  timings: [string, number][]
  longTasks: number
  resources: { url: string; type: string; duration: number; size: number }[]
  warnings: string[]
}

export interface GitStatus {
  branch: string
  files: { path: string; status: string }[]
  log: string[]
}

export interface Preview {
  file: string
  before: string
  after: string
  diff: string
}

/** Where a stylesheet came from, as reported by the page. */
export interface SheetSource {
  url: string
  /** Absolute path that Vite puts on its injected <style> tags. */
  viteFile: string
}

export interface AiSettings {
  provider: 'anthropic' | 'openai'
  model: string
  baseUrl: string
  hasKey: boolean
}

export interface ExtensionInfo {
  key: string
  name: string
  version: string
  permissions: string[]
  /** Has a popup or options page. */
  openable: boolean
  error: string
}

/** Everything the UI can ask the main process for, besides browser, devices and inspector. */
export interface Services {
  history(): { url: string; title: string }[]
  /** What was typed in the address bar, newest first. */
  typedQueries(): string[]
  /** PNG (base64) of a device viewport, or of the active tab when deviceId is null. */
  capture(deviceId: string | null, fullPage: boolean): string
  extensions(): ExtensionInfo[]
  chromeExtensions(): ExtensionInfo[]
  importExtension(key: string): void
  addExtensionFolder(): void
  removeExtension(key: string): void
  openExtension(key: string): void

  projects(): Project[]
  pickProject(): Project | null
  openProject(path: string): Project
  saveProject(project: Project): void
  closeProject(): void
  listFiles(): string[]
  readFile(file: string): string

  startCommand(command: string): void
  stopCommand(): void
  sendInput(line: string): void
  commandOutput(): { running: boolean; output: string }

  gitStatus(): GitStatus | null
  gitDiff(file: string): string
  gitCommit(files: string[], message: string): string

  previewCssEdit(source: SheetSource, edit: CssEdit): Preview
  previewReplace(file: string, search: string, replace: string): Preview
  applyEdit(preview: Preview): void

  consoleEntries(): ConsoleEntry[]
  clearConsole(): void
  networkEntries(): NetworkEntry[]
  clearNetwork(): void
  responseBody(id: string): string
  /** Saves the tab's requests as a HAR file. False if the save dialog was cancelled. */
  exportHar(): boolean

  /** Console input: runs one expression in the active tab and returns what came back as text. */
  evaluate(expression: string): string
  emulation(): Emulation
  setEmulation(emulation: Emulation): Emulation
  storage(): StorageDump
  setStorage(kind: 'local' | 'session', key: string, value: string): void
  removeStorage(kind: 'local' | 'session', key: string): void
  removeCookie(name: string, domain: string, path: string): void
  clearSiteData(): void
  /** Saved passwords: the interface sees only site and user name; a password goes straight to the clipboard. */
  passwords(): { available: boolean; items: { id: string; site: string; username: string }[] }
  savePassword(site: string, username: string, password: string): { id: string; site: string; username: string }[]
  copyPassword(id: string): void
  copyUsername(id: string): void
  removePassword(id: string): { id: string; site: string; username: string }[]
  /** Separate browsing profiles (own cookies, history, bookmarks); '' is the default one. */
  profiles(): { current: string; all: string[] }
  openProfile(name: string): void
  debuggerState(): DebugState
  setDebugger(exceptions: 'none' | 'uncaught' | 'all'): DebugState
  /** Addresses of the scripts the page has loaded since the debugger was turned on. */
  debugScripts(): string[]
  scriptSource(url: string): string
  addBreakpoint(url: string, line: number): DebugState
  removeBreakpoint(id: string): DebugState
  stepDebugger(step: DebugStep): DebugState
  mocks(): MockRule[]
  setMocks(rules: MockRule[]): MockRule[]
  profiling(): boolean
  startProfile(): void
  stopProfile(): HotFunction[]
  /** Saves the last CPU profile as a .cpuprofile file. False if the save dialog was cancelled. */
  saveProfile(): boolean
  blocker(): { enabled: boolean; blocked: number }
  setBlocker(enabled: boolean): void

  responsiveCheck(): Issue[]
  widthSweep(widths: number[]): WidthReport[]
  accessibilityCheck(): Issue[]
  unusedCss(): string[]
  performanceReport(): Performance

  aiSettings(): AiSettings
  saveAiSettings(settings: Omit<AiSettings, 'hasKey'>, key: string): AiSettings
  askAi(prompt: string): string

  /** Asks for a bookmarks HTML file (Chrome, Firefox, Edge… export it) and merges it. Returns how many were added. */
  importBookmarks(): number
  exportBookmarks(): boolean
  /** Folder where the encrypted bookmarks file lives ('' if none); a folder that Syncthing, Dropbox or similar keeps in step. */
  syncFolder(): string
  chooseSyncFolder(): string
  /** Merges the encrypted file of the sync folder into the bookmarks and writes it back. Returns how many were added. */
  syncBookmarks(passphrase: string): number
  saveFile(name: string, content: string, base64: boolean): boolean
  copyText(text: string): void
  /** Asks GitHub for the latest published release. Sends nothing about the user or their browsing. */
  checkUpdate(): UpdateInfo
}

export type Remote = {
  [K in keyof Services]: (...args: Parameters<Services[K]>) => Promise<ReturnType<Services[K]>>
}

export type Handlers = {
  [K in keyof Services]: (...args: Parameters<Services[K]>) => ReturnType<Services[K]> | Promise<ReturnType<Services[K]>>
}

/** Renderer side: each method is forwarded over the single `call` channel. */
export const services = new Proxy({} as Remote, {
  get: (_target, method: string) => (...args: unknown[]) =>
    (globalThis as unknown as { browser: { call: (method: string, ...args: unknown[]) => Promise<unknown> } }).browser.call(method, ...args)
})

export const errorText = (reason: unknown): string => String(reason).replace(/^.*Error invoking remote method 'call': (Error: )?/, '')
