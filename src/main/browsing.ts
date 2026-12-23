import { shell, type DownloadItem, type Session } from 'electron'
import type { Download, DownloadAction } from '../shared/ipc'
import type { openStore } from './store'

const LIMIT = 1000

export interface Visit {
  url: string
  title: string
}

/** Visited pages, newest first, one entry per address. */
export class History {
  constructor(private readonly store: ReturnType<typeof openStore>) {}

  list(): Visit[] {
    return this.store.get<Visit[]>('history', [])
  }

  add(url: string, title: string): void {
    if (!/^(https?|file):/.test(url)) return
    const list = this.list()
    if (list[0]?.url === url && list[0].title === title) return
    this.store.set('history', [{ url, title }, ...list.filter((v) => v.url !== url)].slice(0, LIMIT))
  }

  remove(url: string): void {
    this.store.set('history', this.list().filter((v) => v.url !== url))
  }

  clear(): void {
    this.store.set('history', [])
  }
}

/** Downloads of this run. Electron asks where to save each one. */
export class Downloads {
  private items: { id: number; item: DownloadItem }[] = []
  private nextId = 1

  constructor(session: Session, onChange: () => void) {
    session.on('will-download', (_event, item) => {
      this.items = [{ id: this.nextId++, item }, ...this.items]
      item.on('updated', onChange)
      item.once('done', onChange)
      onChange()
    })
  }

  list(): Download[] {
    return this.items.map(({ id, item }) => ({
      id,
      name: item.getFilename(),
      percent: item.getTotalBytes() ? Math.round((item.getReceivedBytes() / item.getTotalBytes()) * 100) : 0,
      state: item.getState(),
      paused: item.isPaused()
    }))
  }

  control(id: number, action: DownloadAction): void {
    const item = this.items.find((d) => d.id === id)?.item
    if (!item || item.getState() === 'completed') return
    if (action === 'pause') item.pause()
    else if (action === 'resume') item.resume()
    else if (action === 'cancel') item.cancel()
  }

  /** The UI names a download by id, never by path. */
  show(id: number): void {
    const found = this.items.find((d) => d.id === id)
    if (found?.item.getState() === 'completed') shell.showItemInFolder(found.item.getSavePath())
  }

  clear(): void {
    this.items = this.items.filter((d) => d.item.getState() === 'progressing')
  }
}
