import { describe, expect, test } from 'vitest'
import { cascade, pathTo, toTree, type CdpMatched } from '../src/shared/inspect'

const decl = (name: string, value: string, extra = {}) => ({ name, value, ...extra })
const rule = (selector: string, specificity: [number, number, number], declarations: ReturnType<typeof decl>[]) => ({
  matchingSelectors: [0],
  rule: {
    origin: 'regular',
    selectorList: { selectors: [{ text: selector, specificity: { a: specificity[0], b: specificity[1], c: specificity[2] } }] },
    style: { cssProperties: declarations }
  }
})
const status = (matched: CdpMatched) =>
  cascade(matched).flatMap((r) => r.declarations.map((d) => `${r.selector} ${d.name}:${d.value} ${d.status}`))

describe('cascade', () => {
  test('later rules and inline style override, !important wins', () => {
    const matched: CdpMatched = {
      // CDP lists matched rules from lowest to highest precedence.
      matchedCSSRules: [
        rule('p', [0, 0, 1], [decl('color', 'red', { important: true }), decl('margin', '0')]),
        rule('.a', [0, 1, 0], [decl('color', 'blue'), decl('margin', '1px')])
      ],
      inlineStyle: { cssProperties: [decl('margin', '2px')] }
    }
    expect(status(matched)).toEqual([
      'element.style margin:2px active',
      '.a color:blue overridden',
      '.a margin:1px overridden',
      'p color:red active',
      'p margin:0 overridden'
    ])
  })

  test('a shorthand stays active while one of its longhands still applies', () => {
    const margin = decl('margin', '0', { longhandsProperties: [{ name: 'margin-top' }, { name: 'margin-left' }] })
    expect(status({ matchedCSSRules: [rule('p', [0, 0, 1], [margin]), rule('.a', [0, 1, 0], [decl('margin-top', '4px')])] })).toEqual([
      '.a margin-top:4px active',
      'p margin:0 active'
    ])
  })

  test('only inheritable properties come from ancestors; invalid ones are flagged', () => {
    const result = cascade({
      matchedCSSRules: [rule('b', [0, 0, 1], [decl('colr', 'red', { parsedOk: false })])],
      inherited: [{ matchedCSSRules: [rule('body', [0, 0, 1], [decl('color', 'green'), decl('padding', '9px')])] }]
    })
    expect(result.map((r) => [r.selector, r.inherited, r.declarations.map((d) => `${d.name} ${d.status}`)])).toEqual([
      ['b', false, ['colr invalid']],
      ['body', true, ['color active']]
    ])
    expect(result[1]!.specificity).toBe('0,0,1')
  })
})

describe('tree', () => {
  const dom = {
    nodeType: 9,
    backendNodeId: 1,
    nodeName: '#document',
    children: [
      {
        nodeType: 1,
        backendNodeId: 2,
        nodeName: 'DIV',
        localName: 'div',
        attributes: ['id', 'x', 'class', 'a b'],
        children: [
          { nodeType: 3, backendNodeId: 3, nodeName: '#text', nodeValue: '  \n ' },
          { nodeType: 3, backendNodeId: 4, nodeName: '#text', nodeValue: ' hi ' }
        ]
      }
    ]
  }

  test('keeps elements and non-blank text', () => {
    expect(toTree(dom)).toEqual([
      { id: 2, tag: 'div', attributes: [['id', 'x'], ['class', 'a b']], children: [{ id: 4, tag: '', text: 'hi', attributes: [], children: [] }] }
    ])
  })

  test('pathTo returns ancestors ids', () => {
    expect(pathTo(toTree(dom), 4)).toEqual([2, 4])
    expect(pathTo(toTree(dom), 99)).toBeNull()
  })
})
