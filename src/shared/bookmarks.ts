import type { Bookmark } from './ipc'

const TO_TEXT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" }
const TO_HTML: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

const decode = (text: string): string => text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => TO_TEXT[entity] ?? entity)
const encode = (text: string): string => text.replace(/[&<>"']/g, (char) => TO_HTML[char] ?? char)

/** Reads the Netscape bookmarks file that Chrome, Firefox, Edge, Brave and Safari export. Only http(s) links are kept. */
export function parseBookmarks(html: string): Bookmark[] {
  const seen = new Set<string>()
  const found: Bookmark[] = []
  for (const match of html.matchAll(/<a\s([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = /href\s*=\s*"([^"]*)"/i.exec(match[1] ?? '')?.[1]
    if (!href) continue
    const url = decode(href)
    if (!/^https?:\/\//i.test(url) || !URL.canParse(url) || seen.has(url)) continue
    seen.add(url)
    const title = decode((match[2] ?? '').replace(/<[^>]*>/g, '').trim()).slice(0, 200)
    found.push({ url, title: title || url })
  }
  return found
}

export function exportBookmarks(bookmarks: Bookmark[]): string {
  const rows = bookmarks.map((b) => `    <DT><A HREF="${encode(b.url)}">${encode(b.title)}</A>`)
  return [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>Bookmarks</TITLE>',
    '<H1>Bookmarks</H1>',
    '<DL><p>',
    ...rows,
    '</DL><p>',
    ''
  ].join('\n')
}

/** Adds the incoming bookmarks that are not already saved, keeping the existing order. */
export function mergeBookmarks(current: Bookmark[], incoming: Bookmark[]): Bookmark[] {
  const known = new Set(current.map((b) => b.url))
  return [...current, ...incoming.filter((b) => !known.has(b.url))]
}
