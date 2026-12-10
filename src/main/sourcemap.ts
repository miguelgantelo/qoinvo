import { SourceMap } from 'node:module'

export interface CssMap {
  find(line: number, column: number): string | undefined
}

const MAX_MAP_BYTES = 5_000_000

/** Shortens "webpack:///./src/a/b.scss?x" or "../src/a/b.scss" to the last few path segments. */
export function shortSource(source: string): string {
  const path = source.replace(/^[a-z-]+:\/+/i, '').split(/[?#]/)[0]!
  return path.split('/').filter((part) => part && part !== '.' && part !== '..').slice(-3).join('/')
}

/** Reads a source map (inline data: URL or fetched over http) for a stylesheet. Returns null when there is none or it is unusable. */
export async function loadCssMap(sheetUrl: string, mapUrl: string, fetchText: (url: string) => Promise<string>): Promise<CssMap | null> {
  try {
    let text: string
    if (mapUrl.startsWith('data:')) {
      const [head, body = ''] = [mapUrl.slice(0, mapUrl.indexOf(',')), mapUrl.slice(mapUrl.indexOf(',') + 1)]
      text = head.includes(';base64') ? Buffer.from(body, 'base64').toString('utf8') : decodeURIComponent(body)
    } else {
      const url = new URL(mapUrl, sheetUrl)
      if (!/^https?:$/.test(url.protocol)) return null
      text = await fetchText(url.href)
    }
    if (text.length > MAX_MAP_BYTES) return null
    const map = new SourceMap(JSON.parse(text))
    return {
      find(line, column) {
        const entry = map.findEntry(line, column) as { originalSource?: string; originalLine?: number }
        if (typeof entry.originalSource !== 'string' || typeof entry.originalLine !== 'number') return undefined
        return `${shortSource(entry.originalSource)}:${entry.originalLine + 1}`
      }
    }
  } catch {
    return null
  }
}
