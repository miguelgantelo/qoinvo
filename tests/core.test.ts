import { describe, expect, test } from 'vitest'
import { ENGINES, allLoopback, externalUrl, isLocalDevHost, searchTemplate, toURL, validTemplate } from '../src/shared/url'
import { openStore } from '../src/main/store'
import { exportBookmarks, mergeBookmarks, parseBookmarks } from '../src/shared/bookmarks'

describe('toURL', () => {
  test.each([
    ['localhost:3000', 'http://localhost:3000/'],
    ['127.0.0.1:5173/a?b=1', 'http://127.0.0.1:5173/a?b=1'],
    ['example.com', 'https://example.com/'],
    ['https://example.com/x', 'https://example.com/x'],
    ['/tmp/my site/index.html', 'file:///tmp/my%20site/index.html'],
    ['about:blank', 'about:blank'],
    ['  ', 'about:blank']
  ])('%j -> %s', (input, expected) => expect(toURL(input)).toBe(expected))

  test.each(['how to center a div', 'javascript:alert(1)', 'data:text/html,x'])(
    'searches instead of executing %j',
    (input) => expect(toURL(input)).toBe(`https://duckduckgo.com/?q=${encodeURIComponent(input)}`)
  )
})

describe('search engines', () => {
  test('every built-in engine is an https template with %s', () => {
    for (const engine of ENGINES) expect(engine.url.startsWith('https://') && validTemplate(engine.url)).toBe(true)
  })
  test('toURL searches with the chosen engine', () => {
    expect(toURL('hola mundo', searchTemplate('google', ''))).toBe('https://www.google.com/search?q=hola%20mundo')
    expect(toURL('example.com', searchTemplate('google', ''))).toBe('https://example.com/')
  })
  test('custom templates are validated, bad ones fall back to the default', () => {
    expect(searchTemplate('custom', 'https://s.example/?q=%s')).toBe('https://s.example/?q=%s')
    expect(searchTemplate('custom', 'javascript:alert(%s)')).toBe(ENGINES[0].url)
    expect(searchTemplate('nope', '')).toBe(ENGINES[0].url)
    expect(validTemplate('https://s.example/')).toBe(false)
  })
})

describe('externalUrl', () => {
  test('takes only http(s) URLs from the command line', () => {
    expect(externalUrl(['qoinvo', '--flag', 'http://localhost:3000'])).toBe('http://localhost:3000/')
    expect(externalUrl(['qoinvo', 'file:///etc/passwd', 'javascript:alert(1)', '/tmp/x'])).toBeUndefined()
  })
})

describe('store', () => {
  test('returns fallback when missing and round-trips values', () => {
    const store = openStore(':memory:')
    expect(store.get('session', { urls: [] })).toEqual({ urls: [] })
    store.set('session', { urls: ['a'] })
    store.set('session', { urls: ['b'] })
    expect(store.get('session', { urls: [] })).toEqual({ urls: ['b'] })
    store.close()
  })
})

describe('bookmarks', () => {
  const html = '<DL><DT><A HREF="https://a.com/?x=1&amp;y=2">A &amp; B</A><DT><A HREF="javascript:alert(1)">bad</A><DT><A HREF="https://a.com/?x=1&amp;y=2">dup</A></DL>'
  test('parses http links only, decodes entities, drops duplicates', () => {
    expect(parseBookmarks(html)).toEqual([{ url: 'https://a.com/?x=1&y=2', title: 'A & B' }])
  })
  test('export round-trips and merge skips known urls', () => {
    const list = [{ url: 'https://a.com/?q=1&r=2', title: 'T "q"' }]
    expect(parseBookmarks(exportBookmarks(list))).toEqual(list)
    expect(mergeBookmarks(list, [...list, { url: 'https://b.com/', title: 'b' }])).toHaveLength(2)
  })
})

test('a .test name is trusted only when it resolves to this machine', () => {
  expect(allLoopback(['127.0.0.1', '::1', '::ffff:127.0.0.1'])).toBe(true)
  expect(allLoopback(['127.0.0.1', '10.0.0.5'])).toBe(false)
  expect(allLoopback([])).toBe(false)
})

describe('isLocalDevHost', () => {
  test.each(['localhost', 'LOCALHOST', '127.0.0.1', '[::1]', 'app.localhost', 'shop.test'])('%s is this machine', (host: string) => expect(isLocalDevHost(host)).toBe(true))
  test.each(['example.com', 'localhost.evil.com', 'evil-localhost', 'test', 'notlocalhost', '10.0.0.5', 'my.test.com'])('%s is not', (host: string) => expect(isLocalDevHost(host)).toBe(false))
})
