import type { InspectEvent, InspectRequest } from './inspect'
import type { Colors } from './colors'
import type { Workspace } from './workspace'

export type Theme ='system' | 'light' | 'dark'

export interface Tab {
  id: number
  url: string
  title: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  pinned: boolean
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
}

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
  | { type: 'setHome'; input: string }
  | { type: 'setColors'; colors: Colors }
  | { type: 'setEngine'; id: string; custom: string }
  | { type: 'find'; text: string; forward: boolean; first: boolean }
  | { type: 'findStop' | 'clearDownloads' | 'clearHistory' | 'clearData' | 'reopen' | 'print' | 'pdf' | 'viewSource' | 'savePage' | 'copyUrl' | 'reader' }
  | { type: 'showDownload'; id: number }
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
