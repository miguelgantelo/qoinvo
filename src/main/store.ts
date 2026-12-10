import { DatabaseSync } from 'node:sqlite'

export function openStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)')
  const select = db.prepare('SELECT value FROM kv WHERE key = ?')
  const upsert = db.prepare('INSERT INTO kv VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')

  return {
    get<T>(key: string, fallback: T): T {
      const row = select.get(key) as { value: string } | undefined
      return row ? (JSON.parse(row.value) as T) : fallback
    },
    set(key: string, value: unknown): void {
      upsert.run(key, JSON.stringify(value))
    },
    close: (): void => db.close()
  }
}

export type Store = ReturnType<typeof openStore>
