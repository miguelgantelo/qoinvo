import { describe, expect, it } from 'vitest'
import { loadCssMap, shortSource } from '../src/main/sourcemap'

const MAP = { version: 3, sources: ['../src/styles/button.scss'], names: [], mappings: 'AAAA;AACA;AACA' }
const inline = `data:application/json;base64,${Buffer.from(JSON.stringify(MAP)).toString('base64')}`

describe('css source maps', () => {
  it('maps a compiled line back to the original file and line', async () => {
    const map = await loadCssMap('http://localhost/app.css', inline, async () => '')
    expect(map?.find(0, 0)).toBe('src/styles/button.scss:1')
    expect(map?.find(2, 0)).toBe('src/styles/button.scss:3')
  })

  it('fetches an external map next to the stylesheet', async () => {
    const asked: string[] = []
    const map = await loadCssMap('http://localhost:5173/assets/app.css', 'app.css.map', async (url) => (asked.push(url), JSON.stringify(MAP)))
    expect(asked).toEqual(['http://localhost:5173/assets/app.css.map'])
    expect(map?.find(1, 0)).toBe('src/styles/button.scss:2')
  })

  it('gives up quietly on bad maps and non-http locations', async () => {
    expect(await loadCssMap('http://localhost/a.css', 'file:///etc/passwd', async () => 'x')).toBeNull()
    expect(await loadCssMap('http://localhost/a.css', 'a.css.map', async () => 'not json')).toBeNull()
  })

  it('shortens webpack-style names', () => {
    expect(shortSource('webpack:///./src/a/b/c/d.scss?x=1')).toBe('b/c/d.scss')
  })
})
