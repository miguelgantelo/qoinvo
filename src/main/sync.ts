import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto'
import type { Bookmark } from '../shared/ipc'
import { tr } from '../shared/i18n'

export const SYNC_FILE = 'qoinvo-sync.enc'
export const MIN_PASSPHRASE = 8

const keyFor = (passphrase: string, salt: Buffer): Buffer => scryptSync(passphrase, salt, 32)

/** Encrypts bookmarks with a key derived from the passphrase (scrypt + AES-256-GCM); the passphrase never leaves memory. */
export function seal(bookmarks: Bookmark[], passphrase: string): string {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyFor(passphrase, salt), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(bookmarks), 'utf8'), cipher.final()])
  const b64 = (b: Buffer): string => b.toString('base64')
  return JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), tag: b64(cipher.getAuthTag()), data: b64(data) })
}

/** Decrypts what `seal` wrote. A wrong passphrase, a damaged file and a foreign file all give the same error. */
export function unseal(text: string, passphrase: string): Bookmark[] {
  try {
    const f = JSON.parse(text) as { v: number; salt: string; iv: string; tag: string; data: string }
    if (f.v !== 1) throw new Error('version')
    const decipher = createDecipheriv('aes-256-gcm', keyFor(passphrase, Buffer.from(f.salt, 'base64')), Buffer.from(f.iv, 'base64'))
    decipher.setAuthTag(Buffer.from(f.tag, 'base64'))
    const plain = Buffer.concat([decipher.update(Buffer.from(f.data, 'base64')), decipher.final()]).toString('utf8')
    const list = JSON.parse(plain) as unknown
    if (!Array.isArray(list)) throw new Error('shape')
    return list.filter((b): b is Bookmark => typeof b?.url === 'string' && typeof b.title === 'string' && /^https?:\/\//i.test(b.url) && URL.canParse(b.url))
  } catch {
    throw new Error(tr('Frase incorrecta o archivo dañado'))
  }
}
