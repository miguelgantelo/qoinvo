import { randomUUID } from 'node:crypto'
import type { Store } from './store'
import { tr } from '../shared/i18n'

/** What the operating system's keychain offers (Electron's safeStorage); injected so it can be tested. */
export interface Cipher {
  available(): boolean
  encrypt(text: string): string
  decrypt(data: string): string
}

export interface VaultItem {
  id: string
  site: string
  username: string
}
interface Stored extends VaultItem {
  secret: string
}

const KEY = 'vault'

/**
 * Saved passwords, encrypted with the OS keychain. The interface only ever sees site and user name:
 * a password leaves this module only into the clipboard, on request. Nothing is stored in plain text.
 */
export class Vault {
  constructor(
    private readonly store: Store,
    private readonly cipher: Cipher
  ) {}

  private read(): Stored[] {
    return this.store.get<Stored[]>(KEY, [])
  }

  available(): boolean {
    return this.cipher.available()
  }

  list(): VaultItem[] {
    return this.read().map(({ id, site, username }) => ({ id, site, username }))
  }

  save(site: string, username: string, password: string): VaultItem[] {
    if (!this.cipher.available()) throw new Error(tr('Este sistema no ofrece un almacén seguro de claves; no se guarda nada en texto plano'))
    const cleanSite = site.trim().toLowerCase()
    if (!cleanSite || !username.trim() || !password) throw new Error(tr('Indica sitio, usuario y contraseña'))
    const rest = this.read().filter((p) => !(p.site === cleanSite && p.username === username.trim()))
    this.store.set(KEY, [...rest, { id: randomUUID(), site: cleanSite, username: username.trim(), secret: this.cipher.encrypt(password) }])
    return this.list()
  }

  password(id: string): string {
    const item = this.read().find((p) => p.id === id)
    if (!item) throw new Error(tr('No existe esa contraseña'))
    return this.cipher.decrypt(item.secret)
  }

  username(id: string): string {
    const item = this.read().find((p) => p.id === id)
    if (!item) throw new Error(tr('No existe esa contraseña'))
    return item.username
  }

  remove(id: string): VaultItem[] {
    this.store.set(KEY, this.read().filter((p) => p.id !== id))
    return this.list()
  }
}
