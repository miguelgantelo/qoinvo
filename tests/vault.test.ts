import { describe, expect, it } from 'vitest'
import { Vault, type Cipher } from '../src/main/vault'

const memoryStore = () => {
  const data = new Map<string, string>()
  return {
    get: <T>(key: string, fallback: T): T => (data.has(key) ? (JSON.parse(data.get(key)!) as T) : fallback),
    set: (key: string, value: unknown) => void data.set(key, JSON.stringify(value)),
    raw: () => [...data.values()].join(),
    close: () => {}
  }
}
const cipher = (available = true): Cipher => ({
  available: () => available,
  encrypt: (t) => Buffer.from([...t].reverse().join('')).toString('base64'),
  decrypt: (d) => [...Buffer.from(d, 'base64').toString()].reverse().join('')
})

describe('vault', () => {
  it('lists only site and user, never the password', () => {
    const store = memoryStore()
    const vault = new Vault(store as never, cipher())
    const [item] = vault.save(' Example.COM ', 'ana', 's3cret!')
    expect(item).toEqual({ id: expect.any(String), site: 'example.com', username: 'ana' })
    expect(JSON.stringify(vault.list())).not.toContain('s3cret')
    expect(store.raw()).not.toContain('s3cret!')
    expect(vault.password(item!.id)).toBe('s3cret!')
  })
  it('replaces the entry of the same site and user', () => {
    const vault = new Vault(memoryStore() as never, cipher())
    vault.save('a.com', 'ana', 'one')
    const items = vault.save('a.com', 'ana', 'two')
    expect(items).toHaveLength(1)
    expect(vault.password(items[0]!.id)).toBe('two')
  })
  it('refuses to store anything without a keychain', () => {
    const vault = new Vault(memoryStore() as never, cipher(false))
    expect(() => vault.save('a.com', 'ana', 'x')).toThrow(/almacén seguro/)
    expect(vault.list()).toEqual([])
  })
  it('removes entries and rejects empty fields', () => {
    const vault = new Vault(memoryStore() as never, cipher())
    const [item] = vault.save('a.com', 'ana', 'x')
    expect(vault.remove(item!.id)).toEqual([])
    expect(() => vault.save('', 'ana', 'x')).toThrow()
    expect(() => vault.password('nope')).toThrow()
  })
})
