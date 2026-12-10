import { describe, expect, it } from 'vitest'
import { isNewer, parseRelease } from '../src/shared/update'

describe('update check', () => {
  it('compares versions numerically, not as text', () => {
    expect(isNewer('0.9.0', '0.10.0')).toBe(true)
    expect(isNewer('0.2.0', 'v0.2.1')).toBe(true)
    expect(isNewer('0.2.0', '0.2.0')).toBe(false)
    expect(isNewer('1.0.0', '0.9.9')).toBe(false)
    expect(isNewer('1.0', '1.0.1')).toBe(true)
  })

  it('reads a GitHub release and ignores a foreign link', () => {
    const page = 'https://github.com/x/y/releases'
    expect(parseRelease({ tag_name: 'v0.3.0', html_url: 'https://github.com/x/y/releases/tag/v0.3.0' }, '0.2.0', page)).toEqual({
      current: '0.2.0',
      latest: '0.3.0',
      url: 'https://github.com/x/y/releases/tag/v0.3.0',
      newer: true
    })
    expect(parseRelease({ tag_name: 'v0.3.0', html_url: 'https://evil.example/' }, '0.2.0', page).url).toBe(page)
    expect(parseRelease(null, '0.2.0', page)).toEqual({ current: '0.2.0', latest: null, url: page, newer: false })
  })
})
