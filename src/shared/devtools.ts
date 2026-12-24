import type { NetworkEntry } from './services'

/** Everything a request needs to be repeated outside the browser. */
type Request = Pick<NetworkEntry, 'method' | 'url' | 'requestHeaders' | 'postData'>

// Chrome adds these itself; repeating them by hand makes the copied command fail or lie.
const SKIPPED = /^(:|host$|content-length$|connection$|accept-encoding$)/i
const headersOf = (request: Request): [string, string][] => Object.entries(request.requestHeaders).filter(([name]) => !SKIPPED.test(name))
const quote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`

export function toCurl(request: Request): string {
  const parts = ['curl', quote(request.url)]
  if (request.method !== 'GET') parts.push('-X', request.method)
  for (const [name, value] of headersOf(request)) parts.push('-H', quote(`${name}: ${value}`))
  if (request.postData) parts.push('--data-raw', quote(request.postData))
  return parts.join(' ')
}

export function toFetch(request: Request): string {
  const init: Record<string, unknown> = { method: request.method, headers: Object.fromEntries(headersOf(request)) }
  if (request.postData) init['body'] = request.postData
  return `fetch(${JSON.stringify(request.url)}, ${JSON.stringify(init, null, 2)})`
}

/** A HAR gets attached to bug reports and shared, so session credentials never go in it. */
const CREDENTIALS = /^(authorization|proxy-authorization|cookie|set-cookie|x-api-key|x-auth-token)$/i

/** HAR 1.2, the format every browser and tool (Charles, WebPageTest…) can open. */
export function toHar(entries: NetworkEntry[], version: string, now = new Date()): string {
  const pairs = (headers: Record<string, string>) => Object.entries(headers).map(([name, value]) => ({ name, value: CREDENTIALS.test(name) ? '[redacted]' : value }))
  const har = {
    log: {
      version: '1.2',
      creator: { name: 'Qoinvo', version },
      entries: entries.map((e) => ({
        startedDateTime: now.toISOString(),
        time: e.duration,
        request: {
          method: e.method,
          url: e.url,
          httpVersion: 'HTTP/1.1',
          headers: pairs(e.requestHeaders),
          queryString: [...new URL(e.url, 'http://x').searchParams].map(([name, value]) => ({ name, value })),
          cookies: [],
          headersSize: -1,
          bodySize: e.postData.length,
          ...(e.postData && { postData: { mimeType: e.requestHeaders['content-type'] ?? '', text: e.postData } })
        },
        response: {
          status: e.status,
          statusText: e.failed,
          httpVersion: 'HTTP/1.1',
          headers: pairs(e.responseHeaders),
          cookies: [],
          content: { size: e.size, mimeType: e.responseHeaders['content-type'] ?? '' },
          redirectURL: e.responseHeaders['location'] ?? '',
          headersSize: -1,
          bodySize: e.size
        },
        cache: {},
        timings: { send: 0, wait: e.duration, receive: 0 }
      }))
    }
  }
  return JSON.stringify(har, null, 2)
}

export const USER_AGENTS = [
  { id: 'default', name: 'Predeterminado', value: '' },
  {
    id: 'iphone',
    name: 'iPhone (Safari)',
    value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
  },
  {
    id: 'android',
    name: 'Android (Chrome)',
    value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
  },
  { id: 'firefox', name: 'Firefox (escritorio)', value: 'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0' },
  {
    id: 'safari',
    name: 'Safari (macOS)',
    value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15'
  },
  { id: 'googlebot', name: 'Googlebot', value: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' }
] as const

export const VISION = [
  ['none', 'Visión normal'],
  ['blurredVision', 'Visión borrosa'],
  ['reducedContrast', 'Contraste reducido'],
  ['protanopia', 'Protanopia (sin rojo)'],
  ['deuteranopia', 'Deuteranopia (sin verde)'],
  ['tritanopia', 'Tritanopia (sin azul)'],
  ['achromatopsia', 'Acromatopsia (sin color)']
] as const

/** Same presets as Chrome DevTools: bytes per second and round trip in ms. */
export const THROTTLE = {
  none: { label: 'Sin límite', latency: 0, down: -1, up: -1 },
  fast3g: { label: '3G rápido', latency: 562, down: 180_000, up: 84_375 },
  slow3g: { label: '3G lento', latency: 2000, down: 50_000, up: 50_000 }
} as const

export type ThrottleId = keyof typeof THROTTLE

/** Tweaks applied to one tab. Everything off is how a page normally loads. */
export interface Emulation {
  userAgent: string
  vision: (typeof VISION)[number][0]
  colorScheme: '' | 'light' | 'dark'
  reducedMotion: boolean
  printMedia: boolean
  noScript: boolean
  cacheOff: boolean
  throttle: ThrottleId
}

export const NO_EMULATION: Emulation = {
  userAgent: '',
  vision: 'none',
  colorScheme: '',
  reducedMotion: false,
  printMedia: false,
  noScript: false,
  cacheOff: false,
  throttle: 'none'
}

/** Anything from the UI becomes a safe Emulation; unknown values fall back to "off". */
export function parseEmulation(value: unknown): Emulation {
  const v = (value ?? {}) as Partial<Record<keyof Emulation, unknown>>
  const userAgent = typeof v.userAgent === 'string' ? v.userAgent.replace(/[\r\n]/g, ' ').trim().slice(0, 512) : ''
  return {
    userAgent,
    vision: VISION.some(([id]) => id === v.vision) ? (v.vision as Emulation['vision']) : 'none',
    colorScheme: v.colorScheme === 'light' || v.colorScheme === 'dark' ? v.colorScheme : '',
    reducedMotion: v.reducedMotion === true,
    printMedia: v.printMedia === true,
    noScript: v.noScript === true,
    cacheOff: v.cacheOff === true,
    throttle: typeof v.throttle === 'string' && Object.hasOwn(THROTTLE, v.throttle) ? (v.throttle as ThrottleId) : 'none'
  }
}

export const isEmulating = (emulation: Emulation): boolean => JSON.stringify(emulation) !== JSON.stringify(NO_EMULATION)

/** Hosts that only serve ads or tracking. Matching a host also matches its subdomains. */
export const BLOCKED_HOSTS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.com',
  'google-analytics.com',
  'googletagmanager.com',
  'googletagservices.com',
  'connect.facebook.net',
  'scorecardresearch.com',
  'taboola.com',
  'outbrain.com',
  'adnxs.com',
  'criteo.com',
  'criteo.net',
  'hotjar.com',
  'quantserve.com',
  'amazon-adsystem.com',
  'adsrvr.org',
  'pubmatic.com',
  'rubiconproject.com',
  'moatads.com',
  'mathtag.com',
  'bat.bing.com',
  'adform.net',
  'adsafeprotected.com',
  'advertising.com',
  'adition.com',
  'agkn.com',
  'bidswitch.net',
  'bluekai.com',
  'casalemedia.com',
  'chartbeat.net',
  'clarity.ms',
  'contextweb.com',
  'crwdcntrl.net',
  'demdex.net',
  'everesttech.net',
  'exelator.com',
  'fullstory.com',
  'gemius.pl',
  'hs-analytics.net',
  'id5-sync.com',
  'indexww.com',
  'inmobi.com',
  'krxd.net',
  'liadm.com',
  'lijit.com',
  'mixpanel.com',
  'mookie1.com',
  'narrative.io',
  'newrelic.com',
  'nr-data.net',
  'onetag-sys.com',
  'openx.net',
  'optimizely.com',
  'owneriq.net',
  'permutive.com',
  'pingdom.net',
  'rlcdn.com',
  'segment.io',
  'serving-sys.com',
  'sharethrough.com',
  'simpli.fi',
  'smaato.net',
  'smartadserver.com',
  'sovrn.com',
  'spotxchange.com',
  'tapad.com',
  'teads.tv',
  'tiqcdn.com',
  'tremorhub.com',
  'turn.com',
  'undertone.com',
  'yieldmo.com',
  'zemanta.com',
  '2mdn.net',
  'ads-twitter.com',
  'ads.linkedin.com',
  'analytics.tiktok.com',
  'static.ads-twitter.com',
  'px.ads.linkedin.com',
  'snap.licdn.com',
  'sc-static.net',
  'mc.yandex.ru',
  'top-fwz1.mail.ru',
  'counter.yadro.ru',
  'hm.baidu.com',
  'cnzz.com'
]

/** Should this request be cancelled? Only third-party subresources: pages the user opens are never blocked. */
export function isBlocked(url: string, pageUrl: string, resourceType: string, hosts: readonly string[] = BLOCKED_HOSTS): boolean {
  if (resourceType === 'mainFrame' || !URL.canParse(url)) return false
  const target = new URL(url)
  if (!/^https?:$/.test(target.protocol)) return false
  if (URL.canParse(pageUrl) && new URL(pageUrl).hostname === target.hostname) return false
  return hosts.some((host) => target.hostname === host || target.hostname.endsWith(`.${host}`))
}

export interface CookieRow {
  name: string
  value: string
  domain: string
  path: string
  secure: boolean
  httpOnly: boolean
  /** Unix seconds, or 0 for a session cookie. */
  expires: number
}

export interface StorageDump {
  cookies: CookieRow[]
  local: [string, string][]
  session: [string, string][]
}

export type StorageKind = 'local' | 'session' | 'cookie'

/** One rule of "Simular respuestas": answer a request with a fixed reply, or cancel it. */
export interface MockRule {
  /** URL text to look for; `*` matches anything in between. */
  pattern: string
  action: 'mock' | 'block'
  status: number
  contentType: string
  body: string
  enabled: boolean
}

export const NEW_MOCK: MockRule = { pattern: '', action: 'mock', status: 200, contentType: 'application/json', body: '{}', enabled: true }

/** Accepts only well-formed rules; anything else from the interface is dropped. */
export function parseMocks(value: unknown): MockRule[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((raw): MockRule[] => {
    const r = (raw ?? {}) as Record<string, unknown>
    if (typeof r['pattern'] !== 'string' || !r['pattern'].trim()) return []
    const status = Number(r['status'])
    return [
      {
        pattern: r['pattern'].trim(),
        action: r['action'] === 'block' ? 'block' : 'mock',
        status: Number.isInteger(status) && status >= 100 && status <= 599 ? status : 200,
        contentType: typeof r['contentType'] === 'string' && r['contentType'] ? r['contentType'] : 'text/plain',
        body: typeof r['body'] === 'string' ? r['body'] : '',
        enabled: r['enabled'] !== false
      }
    ]
  })
}

export function matchMock(url: string, rules: readonly MockRule[]): MockRule | undefined {
  return rules.find((rule) => {
    if (!rule.enabled) return false
    const source = rule.pattern.split('*').map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')
    return new RegExp(source).test(url)
  })
}

interface ProfileNode {
  id: number
  callFrame: { functionName: string; url: string; lineNumber: number }
  hitCount?: number
}
export interface CpuProfile {
  nodes: ProfileNode[]
  samples?: number[]
  timeDeltas?: number[]
}
export interface HotFunction {
  name: string
  where: string
  /** Self time in milliseconds. */
  ms: number
}

/** Functions ordered by the time spent in themselves (not in what they call). */
export function topFunctions(profile: CpuProfile, limit = 15): HotFunction[] {
  const self = new Map<number, number>()
  const { samples = [], timeDeltas = [] } = profile
  samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (timeDeltas[i] ?? 0)))
  const byName = new Map<string, HotFunction>()
  for (const node of profile.nodes) {
    const micros = self.get(node.id) ?? 0
    const { functionName, url, lineNumber } = node.callFrame
    if (!micros || functionName === '(idle)' || functionName === '(program)') continue
    const name = functionName || '(anónima)'
    const where = url ? `${url}:${lineNumber + 1}` : '(interna)'
    const key = `${name}|${where}`
    const found = byName.get(key)
    byName.set(key, { name, where, ms: (found?.ms ?? 0) + micros / 1000 })
  }
  return [...byName.values()].sort((a, b) => b.ms - a.ms).slice(0, limit)
}

export interface DebugFrame {
  name: string
  where: string
}
export interface DebugPause {
  reason: string
  frames: DebugFrame[]
  /** Variables of the top frame's local scope, as text. */
  locals: [string, string][]
}
export interface DebugState {
  enabled: boolean
  /** When to stop on errors: never, only uncaught ones, or every thrown one. */
  exceptions: 'none' | 'uncaught' | 'all'
  breakpoints: { id: string; url: string; line: number }[]
  paused: DebugPause | null
}
export type DebugStep = 'resume' | 'over' | 'into' | 'out'
export const NO_DEBUG: DebugState = { enabled: false, exceptions: 'none', breakpoints: [], paused: null }
