import { describe, expect, test } from 'vitest'
import { EMPTY, apply, current, redo, toCss, undo } from '../src/shared/edits'
import { editCss, lineDiff, parseProposals, replaceOnce } from '../src/shared/source'

describe('edit history', () => {
  const edit = (property: string, before: string, after: string) => ({ node: 1, property, before, after })

  test('undo and redo walk the stack, a new edit drops the redo branch', () => {
    const two = apply(apply(EMPTY, edit('width', '', '10px')), edit('width', '10px', '20px'))
    const [back, undone] = undo(two)
    expect(undone).toMatchObject({ property: 'width', value: '10px' })
    expect(redo(back)[1]).toMatchObject({ value: '20px' })
    expect(redo(apply(back, edit('color', '', 'red')))[1]).toBeNull()
    expect(two.done).toHaveLength(2)
  })

  test('current keeps the latest value per property and drops no-ops', () => {
    let history = apply(EMPTY, edit('width', '', '10px'))
    history = apply(history, edit('width', '10px', '20px'))
    history = apply(history, edit('color', '', 'red'))
    history = apply(history, edit('color', 'red', ''))
    expect(current(history, 1)).toEqual([['width', '20px']])
    expect(toCss('#a', current(history, 1))).toBe('#a {\n  width: 20px;\n}\n')
  })
})

describe('source editing', () => {
  const css = `/* keep */\n.card {\n    color: red; /* why */\n}\n@media (max-width: 600px) {\n  .card { color: blue }\n}\n`

  test('changes only the matching rule and preserves formatting', () => {
    const top = editCss(css, { selector: '.card', media: '', changes: [['color', 'green']] })
    expect(top).toBe(css.replace('color: red;', 'color: green;'))
    const mobile = editCss(css, { selector: '.card', media: '(max-width: 600px)', changes: [['color', 'pink']] })
    expect(mobile).toBe(css.replace('color: blue', 'color: pink'))
    const added = editCss(css, { selector: '.card', media: '', changes: [['width', '10px']] })
    expect(added).toContain('    width: 10px')
    expect(added).toContain('/* why */')
  })

  test('refuses missing or ambiguous rules and unsafe values', () => {
    expect(() => editCss(css, { selector: '.nope', media: '', changes: [['color', 'x']] })).toThrow(/No se encontró/)
    expect(() => editCss('a{}\na{}', { selector: 'a', media: '', changes: [['color', 'x']] })).toThrow(/2 reglas/)
    expect(() => editCss(css, { selector: '.card', media: '', changes: [['color', 'red} body{x:y']] })).toThrow(/no válida/)
  })

  test('maps CSS module hashes back to authored class names', () => {
    const result = editCss('.card { color: red }', { selector: '._card_1a2b3_1', media: '', changes: [['color', 'blue']] }, true)
    expect(result).toBe('.card { color: blue }')
  })

  test('diff shows only the changed lines', () => {
    expect(lineDiff('a\nb\nc', 'a\nB\nc')).toBe('@@ line 2\n-b\n+B')
  })

  test('parses proposals and applies them only when the search text is unique', () => {
    const reply = 'Fix:\n```edit src/a.css\n<<<<<<< SEARCH\ncolor: red;\n=======\ncolor: blue;\n>>>>>>> REPLACE\n```\n'
    expect(parseProposals(reply)).toEqual([{ file: 'src/a.css', search: 'color: red;', replace: 'color: blue;' }])
    expect(replaceOnce('x { color: red; }', 'color: red;', 'color: $&;')).toBe('x { color: $&; }')
    expect(() => replaceOnce('aa', 'a', 'b')).toThrow(/2 veces/)
    expect(() => replaceOnce('aa', 'z', 'b')).toThrow(/0 veces/)
  })
})
