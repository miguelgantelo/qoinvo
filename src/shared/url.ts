/** Free search engines: each is just a results page, so no account or key is needed. */
export const ENGINES = [
  { id: 'duckduckgo', name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  { id: 'google', name: 'Google', url: 'https://www.google.com/search?q=%s' },
  { id: 'bing', name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  { id: 'brave', name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
  { id: 'ecosia', name: 'Ecosia', url: 'https://www.ecosia.org/search?q=%s' },
  { id: 'startpage', name: 'Startpage', url: 'https://www.startpage.com/do/search?q=%s' },
  { id: 'qwant', name: 'Qwant', url: 'https://www.qwant.com/?q=%s' },
  { id: 'yahoo', name: 'Yahoo', url: 'https://search.yahoo.com/search?p=%s' },
  { id: 'mojeek', name: 'Mojeek', url: 'https://www.mojeek.com/search?q=%s' }
] as const

export const DEFAULT_SEARCH: string = ENGINES[0].url

/** A custom engine (for example a SearXNG instance) must be an http(s) URL with %s where the query goes. */
export function validTemplate(template: string): boolean {
  return template.includes('%s') && /^https?:\/\//i.test(template) && URL.canParse(template.replace('%s', 'x'))
}

/** URL template for a saved choice; anything unknown falls back to the default. */
export function searchTemplate(id: string, custom: string): string {
  if (id === 'custom') return validTemplate(custom) ? custom : DEFAULT_SEARCH
  return ENGINES.find((engine) => engine.id === id)?.url ?? DEFAULT_SEARCH
}

/** Address bar input -> safe URL. Anything not recognised as an address is searched. */
export function toURL(input: string, template: string = DEFAULT_SEARCH): string {
  const text = input.trim()
  if (!text || text === 'about:blank') return 'about:blank'
  if (text.startsWith('/')) return new URL(`file://${encodeURI(text)}`).href
  const search = () => template.replace('%s', encodeURIComponent(text))
  if (/^(https?|file):\/\//i.test(text)) return parse(text) ?? search()
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(text)) return parse(`http://${text}`) ?? search()
  if (/^[^\s/:]+\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text)) return parse(`https://${text}`) ?? search()
  return search()
}

function parse(url: string): string | undefined {
  return URL.canParse(url) ? new URL(url).href : undefined
}

/** First http(s) URL in a command line, for `qoinvo http://localhost:3000`. Nothing else is opened from outside. */
export function externalUrl(argv: readonly string[]): string | undefined {
  const arg = argv.slice(1).find((a) => /^https?:\/\//i.test(a) && URL.canParse(a))
  return arg && new URL(arg).href
}

/** Hosts that only ever mean this machine: localhost, loopback addresses and the reserved .localhost and .test names. */
export function isLocalDevHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.endsWith('.localhost') || host.endsWith('.test')
}

/** True when every address a name resolved to is this machine. */
export const allLoopback = (addresses: string[]): boolean => addresses.length > 0 && addresses.every((a) => a === '::1' || /^(::ffff:)?127\./.test(a))
