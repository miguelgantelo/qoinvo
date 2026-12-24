import { describe, expect, it } from 'vitest'
import { isBlocked, isEmulating, matchMock, NEW_MOCK, NO_EMULATION, parseEmulation, parseMocks, toCurl, toFetch, toHar, topFunctions } from '../src/shared/devtools'
import type { NetworkEntry } from '../src/shared/services'

const entry = (patch: Partial<NetworkEntry> = {}): NetworkEntry => ({
  id: '1',
  method: 'POST',
  url: 'https://api.test/items?page=2',
  type: 'Fetch',
  status: 201,
  failed: '',
  start: 1,
  duration: 120,
  size: 40,
  requestHeaders: { 'content-type': 'application/json', host: 'api.test', ':authority': 'api.test', 'x-note': "it's" },
  responseHeaders: { 'content-type': 'application/json' },
  postData: '{"a":1}',
  ...patch
})

describe('copy request', () => {
  it('builds a cURL command without the headers Chrome adds itself and escapes quotes', () => {
    expect(toCurl(entry())).toBe(
      `curl 'https://api.test/items?page=2' -X POST -H 'content-type: application/json' -H 'x-note: it'\\''s' --data-raw '{"a":1}'`
    )
  })

  it('leaves out -X for GET and the body when there is none', () => {
    expect(toCurl(entry({ method: 'GET', postData: '', requestHeaders: {} }))).toBe(`curl 'https://api.test/items?page=2'`)
  })

  it('builds a fetch call that runs as written', () => {
    const code = toFetch(entry())
    expect(code.startsWith('fetch("https://api.test/items?page=2", {')).toBe(true)
    const init = JSON.parse(code.slice(code.indexOf('{', 8), code.lastIndexOf(')')))
    expect(init).toEqual({ method: 'POST', headers: { 'content-type': 'application/json', 'x-note': "it's" }, body: '{"a":1}' })
  })
})

describe('HAR export', () => {
  it('is valid HAR 1.2 with one entry per request', () => {
    const har = JSON.parse(toHar([entry(), entry({ id: '2', method: 'GET', postData: '' })], '9.9.9', new Date('2026-01-02T03:04:05Z')))
    expect(har.log.version).toBe('1.2')
    expect(har.log.creator).toEqual({ name: 'Qoinvo', version: '9.9.9' })
    expect(har.log.entries).toHaveLength(2)
    const [first, second] = har.log.entries
    expect(first.startedDateTime).toBe('2026-01-02T03:04:05.000Z')
    expect(first.request.queryString).toEqual([{ name: 'page', value: '2' }])
    expect(first.request.postData.text).toBe('{"a":1}')
    expect(first.response.status).toBe(201)
    expect(second.request.postData).toBeUndefined()
  })
})

it('keeps credentials out of the HAR', () => {
  const har = toHar([entry({ requestHeaders: { Authorization: 'Bearer abc', Cookie: 'sid=abc' }, responseHeaders: { 'set-cookie': 'sid=abc' } })], '1')
  expect(har).not.toContain('abc')
})

describe('emulation settings', () => {
  it('starts with everything off', () => {
    expect(isEmulating(NO_EMULATION)).toBe(false)
    expect(isEmulating(parseEmulation({ vision: 'protanopia' }))).toBe(true)
  })

  it('turns anything unexpected into "off"', () => {
    expect(parseEmulation(null)).toEqual(NO_EMULATION)
    expect(parseEmulation({ vision: 'x', colorScheme: 'blue', throttle: '__proto__', reducedMotion: 'yes', userAgent: 5 })).toEqual(NO_EMULATION)
  })

  it('keeps valid values and strips line breaks from the user agent', () => {
    const parsed = parseEmulation({ userAgent: ' A\r\nB ', vision: 'tritanopia', colorScheme: 'dark', noScript: true, throttle: 'slow3g' })
    expect(parsed).toMatchObject({ userAgent: 'A  B', vision: 'tritanopia', colorScheme: 'dark', noScript: true, throttle: 'slow3g' })
  })
})

describe('content blocker', () => {
  const page = 'https://news.test/story'
  it('blocks third-party ad and tracking requests, subdomains included', () => {
    expect(isBlocked('https://securepubads.g.doubleclick.net/x.js', page, 'script')).toBe(true)
    expect(isBlocked('https://www.google-analytics.com/collect', page, 'xhr')).toBe(true)
  })

  it('never blocks the page itself, normal sites, or other schemes', () => {
    expect(isBlocked('https://doubleclick.net/', page, 'mainFrame')).toBe(false)
    expect(isBlocked('https://cdn.example.com/app.js', page, 'script')).toBe(false)
    expect(isBlocked('https://notdoubleclick.net/x.js', page, 'script')).toBe(false)
    expect(isBlocked('data:text/plain,hi', page, 'image')).toBe(false)
    expect(isBlocked('http://127.0.0.1:3000/a.js', 'http://127.0.0.1:3000/', 'script')).toBe(false)
  })

  it('lets a site load its own resources even if it is on the list', () => {
    expect(isBlocked('https://taboola.com/a.js', 'https://taboola.com/', 'script')).toBe(false)
  })
})

describe('mock rules', () => {
  const rule = { ...NEW_MOCK, pattern: '/api/*/users' }
  it('matches wildcards and ignores disabled rules', () => {
    expect(matchMock('https://x.dev/api/v1/users?a=1', [rule])).toBe(rule)
    expect(matchMock('https://x.dev/api/v1/items', [rule])).toBeUndefined()
    expect(matchMock('https://x.dev/api/v1/users', [{ ...rule, enabled: false }])).toBeUndefined()
  })
  it('treats regex characters in the pattern literally', () => {
    expect(matchMock('https://x.dev/a.b', [{ ...NEW_MOCK, pattern: 'a.b' }])).toBeDefined()
    expect(matchMock('https://x.dev/axb', [{ ...NEW_MOCK, pattern: 'a.b' }])).toBeUndefined()
  })
  it('drops malformed rules and clamps bad status codes', () => {
    const rules = parseMocks([{ pattern: ' /x ', status: 999, action: 'block' }, { pattern: '' }, 5, null])
    expect(rules).toEqual([{ pattern: '/x', action: 'block', status: 200, contentType: 'text/plain', body: '', enabled: true }])
    expect(parseMocks('nope')).toEqual([])
  })
})

describe('topFunctions', () => {
  it('orders by self time and skips idle', () => {
    const nodes = [
      { id: 1, callFrame: { functionName: '(idle)', url: '', lineNumber: 0 } },
      { id: 2, callFrame: { functionName: 'slow', url: 'http://a/app.js', lineNumber: 9 } },
      { id: 3, callFrame: { functionName: 'fast', url: 'http://a/app.js', lineNumber: 1 } }
    ]
    const top = topFunctions({ nodes, samples: [1, 2, 2, 3], timeDeltas: [5000, 3000, 4000, 1000] })
    expect(top.map((f) => f.name)).toEqual(['slow', 'fast'])
    expect(top[0]).toEqual({ name: 'slow', where: 'http://a/app.js:10', ms: 7 })
  })
})
