import { describe, expect, it } from 'vitest'
import { colorVars, DEFAULT_COLORS, validColors } from '../src/shared/colors'

describe('colors', () => {
  it('leaves the stylesheet alone for the default palette', () => {
    expect(colorVars(DEFAULT_COLORS)).toEqual({})
  })

  it('derives accent, tinted neutrals and highlight from a custom palette', () => {
    const vars = colorVars({ accent: '#2f6fa8', highlight: '#ff0000' })
    expect(vars['--accent']).toContain('#2f6fa8')
    expect(vars['--chrome']).toContain('color-mix')
    expect(vars['--accent2']).toBe('#ff0000')
  })

  it('accepts only hex colours or empty strings', () => {
    expect(validColors({ accent: '#12abEF', highlight: '' })).toBe(true)
    expect(validColors({ accent: 'red', highlight: '' })).toBe(false)
    expect(validColors({ accent: 'url(javascript:alert(1))', highlight: '' })).toBe(false)
    expect(validColors(null)).toBe(false)
  })
})
