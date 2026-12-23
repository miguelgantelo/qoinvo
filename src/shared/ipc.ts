import type { InspectEvent, InspectRequest } from './inspect'
import type { Colors } from './colors'
import type { Workspace } from './workspace'

export type Theme ='system' | 'light' | 'dark'

/** Tab groups are named by colour; the name is what the user sees in the tab menu. */
export const TAB_GROUPS: Record<string, { name: string; color: string }> = {
  rojo: { name: 'Rojo', color: '#dc2626' },
  naranja: { name: 'Naranja', color: '#ea580c' },
  verde: { name: 'Verde', color: '#16a34a' },
  azul: { name: 'Azul', color: '#2563eb' },
  violeta: { name: 'Violeta', color: '#7c3aed' },
  gris: { name: 'Gris', color: '#6b7280' }
}

export interface Tab {
  id: number
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  pinned: boolean
  /** Colour group the tab belongs to (a key of TAB_GROUPS), if any. */
  group?: string
  /** Private tab: in-memory profile, not in history or the saved session. */
  private: boolean
  /** Small data URL of the site's icon, when it has one. */
  favicon?: string
  audible: boolean
  muted: boolean
  error?: string
}

export interface State {
  tabs: Tab[]
  activeId: number
  theme: Theme
  /** Interface language: an id from LANGUAGES. */
  language: string
  home: string
  /** Id from ENGINES, or 'custom'. */
  engine: string
  /** URL template (with %s) used when engine is 'custom'. */
  customEngine: string
  colors: Colors
  /** False until the user has picked a search engine on first run. */
  engineChosen: boolean
  bookmarks: Bookmark[]
  downloads: Download[]
  /** Result of the last find in page, e.g. "2/7". */
  found: string
}

export interface Download {
  id: number
  name: string
  percent: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  paused: boolean
}

export type DownloadAction = 'pause' | 'resume' | 'cancel'

export interface Bookmark {
  url: string
  title: string
}

export type Command =
  | { type: 'new' | 'newPrivate' }
  | { type: 'close' | 'activate'; id: number }
  | { type: 'navigate'; input: string }
  | { type: 'back' | 'forward' | 'reload' | 'stop' | 'home' | 'devtools' | 'bookmark' }
  | { type: 'theme'; theme: Theme }
  | { type: 'language'; language: string }
  | { type: 'setHome'; input: string }
  | { type: 'setColors'; colors: Colors }
  | { type: 'setEngine'; id: string; custom: string }
  | { type: 'find'; text: string; forward: boolean; first: boolean }
  | { type: 'group'; id: number; group: string }
  | { type: 'findStop' | 'clearDownloads' | 'clearHistory' | 'clearData' | 'clearCache' | 'reopen' | 'print' | 'pdf' | 'viewSource' | 'savePage' | 'copyUrl' | 'reader' }
  | { type: 'showDownload'; id: number }
  | { type: 'download'; id: number; action: DownloadAction }
  | { type: 'pin' | 'mute' | 'duplicate' | 'closeOthers' | 'closeRight' | 'tabMenu'; id: number }
  | { type: 'moveTab'; id: number; to: number }
  | { type: 'removeBookmark' | 'removeHistory'; url: string }

export interface Bounds {
  x: number
  y: number
  width: number
  height: number
}

export type MenuAction = 'palette' | 'inspect' | 'debug' | 'find' | 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'history' | 'downloads' | 'bookmarks'

export interface Api {
  getState(): Promise<State>
  run(command: Command): void
  /** Where the page view goes; null hides it so HTML can be drawn there. */
  setBounds(bounds: Bounds | null): void
  onState(listener: (state: State) => void): () => void
  onFocusAddress(listener: () => void): () => void
  getWorkspace(): Promise<Workspace>
  saveWorkspace(workspace: Workspace): void
  /** Hands a mounted device viewport to the main process for emulation. */
  attachDevice(deviceId: string, webContentsId: number): void
  /** Result type depends on the request: see InspectRequest. */
  inspect<T = void>(request: InspectRequest): Promise<T>
  onInspect(listener: (event: InspectEvent) => void): () => void
  /** See Services in services.ts. */
  call(method: string, ...args: unknown[]): Promise<unknown>
  onMenu(listener: (action: MenuAction) => void): () => void
}
