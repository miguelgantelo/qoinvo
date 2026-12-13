import { createHash } from 'node:crypto'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import type { Session } from 'electron'
import type { ExtensionInfo } from '../shared/services'
import type { Store } from './store'
import { tr } from '../shared/i18n'

// ponytail: Linux locations only; add macOS/Windows paths when those builds exist.
const BROWSERS = process.env['DEVBROWSER_CHROME_DIR']
  ? [process.env['DEVBROWSER_CHROME_DIR']]
  : ['google-chrome', 'chromium', 'BraveSoftware/Brave-Browser'].map((dir) => join(homedir(), '.config', dir))

const folders = (path: string): string[] =>
  existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []

const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

function describe(key: string, dir: string): ExtensionInfo & { page: string } {
  const manifest = json(join(dir, 'manifest.json'))
  let name = String(manifest.name)
  const message = /^__MSG_(.+)__$/.exec(name)?.[1]
  if (message) {
    const messages = json(join(dir, '_locales', String(manifest.default_locale), 'messages.json'))
    const found = Object.keys(messages).find((k) => k.toLowerCase() === message.toLowerCase())
    if (found) name = String(messages[found].message)
  }
  const page = String(manifest.action?.default_popup ?? manifest.browser_action?.default_popup ?? manifest.options_ui?.page ?? manifest.options_page ?? '')
  const permissions = [...(manifest.permissions ?? []), ...(manifest.host_permissions ?? [])].filter((p) => typeof p === 'string')
  return { key, name, version: String(manifest.version), permissions, page, openable: page !== '', error: '' }
}

/** Unpacked Chrome extensions, copied into the app profile so Chrome updates cannot move them. */
export class Extensions {
  /** key (folder name) → runtime extension id */
  private loaded = new Map<string, string>()
  private errors = new Map<string, string>()

  constructor(
    private readonly session: Session,
    private readonly store: Store,
    private readonly root: string
  ) {}

  private keys(): string[] {
    return this.store.get<string[]>('extensions', [])
  }

  async loadAll(): Promise<void> {
    for (const key of this.keys()) await this.load(key)
  }

  list(): ExtensionInfo[] {
    return this.keys().map((key) => {
      const error = this.errors.get(key) ?? ''
      try {
        return { ...describe(key, join(this.root, key)), error }
      } catch (reason) {
        return { key, name: key, version: '', permissions: [], openable: false, error: error || String(reason) }
      }
    })
  }

  /** Extensions installed in this computer's browsers. */
  installed(): ExtensionInfo[] {
    const found = new Map<string, ExtensionInfo>()
    for (const [id, dir] of this.sources()) {
      try {
        found.set(id, describe(id, dir))
      } catch {
        // A half-written folder is not something the user can import.
      }
    }
    const mine = this.keys()
    return [...found.values()].filter((e) => !mine.includes(e.key)).sort((a, b) => a.name.localeCompare(b.name))
  }

  async import(id: string): Promise<void> {
    // The UI only sends an id: paths never come from the renderer.
    const dir = this.sources().findLast(([found]) => found === id)?.[1]
    if (!dir) throw new Error(tr('Extensión no encontrada'))
    await this.copy(id, dir)
  }

  async addFolder(dir: string): Promise<void> {
    if (!existsSync(join(dir, 'manifest.json'))) throw new Error(tr('Esa carpeta no tiene manifest.json'))
    await this.copy(createHash('sha256').update(dir).digest('hex').slice(0, 32), dir)
  }

  remove(key: string): void {
    if (!this.keys().includes(key)) return
    const id = this.loaded.get(key)
    if (id) this.session.extensions.removeExtension(id)
    this.loaded.delete(key)
    this.errors.delete(key)
    this.store.set('extensions', this.keys().filter((k) => k !== key))
    rmSync(join(this.root, key), { recursive: true, force: true })
  }

  pageUrl(key: string): string {
    const id = this.loaded.get(key)
    const page = id ? describe(key, join(this.root, key)).page : ''
    if (!page) throw new Error(tr('Esta extensión no tiene página que abrir'))
    return `chrome-extension://${id}/${page.replace(/^\//, '')}`
  }

  private sources(): [id: string, dir: string][] {
    return BROWSERS.flatMap((browser) =>
      folders(browser).flatMap((profile) => {
        const base = join(browser, profile, 'Extensions')
        return folders(base).flatMap((id): [string, string][] => {
          const version = folders(join(base, id)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1)
          return version && /^[a-p]{32}$/.test(id) ? [[id, join(base, id, version)]] : []
        })
      })
    )
  }

  private async copy(key: string, from: string): Promise<void> {
    const to = join(this.root, key)
    this.remove(key)
    // Chrome refuses to load a folder that still carries the store's _metadata.
    cpSync(from, to, { recursive: true, filter: (path) => basename(path) !== '_metadata' })
    await this.load(key)
    const error = this.errors.get(key)
    if (error) {
      this.errors.delete(key)
      rmSync(to, { recursive: true, force: true })
      throw new Error(error)
    }
    this.store.set('extensions', [...this.keys(), key])
  }

  private async load(key: string): Promise<void> {
    try {
      const { id } = await this.session.extensions.loadExtension(join(this.root, key))
      this.loaded.set(key, id)
    } catch (reason) {
      this.errors.set(key, String(reason))
    }
  }
}
