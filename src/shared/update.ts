export interface UpdateInfo {
  current: string
  /** Null when no release has been published yet. */
  latest: string | null
  url: string
  newer: boolean
}

const parts = (version: string): number[] => version.replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0)

/** True when `latest` is a higher dotted version than `current` ("0.10.0" > "0.9.0"). */
export function isNewer(current: string, latest: string): boolean {
  const a = parts(current)
  const b = parts(latest)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (b[i] ?? 0) - (a[i] ?? 0)
    if (diff !== 0) return diff > 0
  }
  return false
}

/** Reads the fields we need from GitHub's "latest release" JSON; anything unexpected means "no release". */
export function parseRelease(json: unknown, current: string, fallbackUrl: string): UpdateInfo {
  const { tag_name, html_url } = (json ?? {}) as { tag_name?: unknown; html_url?: unknown }
  if (typeof tag_name !== 'string') return { current, latest: null, url: fallbackUrl, newer: false }
  const latest = tag_name.replace(/^v/, '')
  const url = typeof html_url === 'string' && /^https:\/\/github\.com\//.test(html_url) ? html_url : fallbackUrl
  return { current, latest, url, newer: isNewer(current, latest) }
}
