export interface TreeNode {
  id: number
  /** Empty for text nodes. */
  tag: string
  text?: string
  attributes: [string, string][]
  children: TreeNode[]
}

export interface Declaration {
  name: string
  value: string
  important: boolean
  status: 'active' | 'overridden' | 'invalid' | 'disabled'
}

export interface Rule {
  selector: string
  specificity: string
  /** "file:line", "user agent" or empty. */
  source: string
  media: string
  inherited: boolean
  /** Stylesheet id, only for rules written by the page author. */
  sheet?: string
  declarations: Declaration[]
}

export interface Details {
  rules: Rule[]
  computed: [string, string][]
  box: { x: number; y: number; width: number; height: number } | null
}

export type Overlay = 'flex' | 'grid'

export type InspectRequest =
  | { type: 'open'; deviceId: string | null }
  | { type: 'close' }
  | { type: 'tree' }
  | { type: 'details'; id: number }
  | { type: 'highlight'; id: number | null }
  | { type: 'pick'; on: boolean }
  | { type: 'overlay'; id: number; kind: Overlay; on: boolean }
  /** Sets an inline style (empty removes it) and returns the previous one. */
  | { type: 'style'; id: number; property: string; value: string }
  /** Reads the element's class attribute, or replaces it when value is given (live only, nothing is saved). Returns the previous value. */
  | { type: 'classes'; id: number; value?: string }
  | { type: 'html'; id: number }
  | { type: 'selector'; id: number }
  | { type: 'source'; sheet: string }

/** `changed`: new document, start over. `mutated`: the page changed its DOM, reread the tree and keep the selection. */
export type InspectEvent = { type: 'picked'; id: number } | { type: 'changed' } | { type: 'mutated' }

// Subsets of the Chrome DevTools Protocol types that are used here.
export interface CdpNode {
  nodeType: number
  backendNodeId: number
  nodeName: string
  localName?: string
  nodeValue?: string
  attributes?: string[]
  children?: CdpNode[]
}

interface CdpProperty {
  name: string
  value: string
  important?: boolean
  parsedOk?: boolean
  disabled?: boolean
  range?: unknown
  longhandsProperties?: { name: string }[]
}

interface CdpStyle {
  cssProperties: CdpProperty[]
  styleSheetId?: string
  range?: unknown
}

interface CdpRuleMatch {
  matchingSelectors: number[]
  rule: {
    origin: string
    styleSheetId?: string
    media?: { text: string }[]
    selectorList: {
      selectors: { text: string; specificity?: { a: number; b: number; c: number }; range?: { startLine: number; startColumn?: number } }[]
    }
    style: CdpStyle
  }
}

export interface CdpMatched {
  inlineStyle?: CdpStyle
  matchedCSSRules?: CdpRuleMatch[]
  inherited?: { inlineStyle?: CdpStyle; matchedCSSRules?: CdpRuleMatch[] }[]
}

const INHERITED =
  /^(--|color$|font|letter-spacing|line-height|text-(align|indent|transform|shadow|wrap)|white-space|word-|visibility|cursor|direction|list-style|border-(collapse|spacing)|caption-side|quotes|writing-mode)/

function declarations(style: CdpStyle): CdpProperty[] {
  // Authored styles list longhand expansions without a range; user agent styles have no ranges at all.
  return style.range ? style.cssProperties.filter((p) => p.range) : style.cssProperties
}

/** Matched styles in precedence order (highest first), marking what actually applies. */
/** Where a rule was written before compilation ("file:line" from a source map), if known. */
export type Original = (sheet: string, line: number, column: number) => string | undefined

export function cascade(matched: CdpMatched, sheetName: (id: string) => string = () => '', original?: Original): Rule[] {
  const levels = [matched, ...(matched.inherited ?? [])]
  const won = new Set<string>()
  const result: Rule[] = []

  levels.forEach((level, depth) => {
    const inherited = depth > 0
    const blocks: { match?: CdpRuleMatch; style: CdpStyle }[] = [
      ...(level.inlineStyle ? [{ style: level.inlineStyle }] : []),
      ...[...(level.matchedCSSRules ?? [])].reverse().map((match) => ({ match, style: match.rule.style }))
    ]
    const usable = (p: CdpProperty) => !inherited || INHERITED.test(p.name)
    const valid = (p: CdpProperty) => !p.disabled && p.parsedOk !== false
    const longhands = (p: CdpProperty) => p.longhandsProperties?.map((l) => l.name) ?? [p.name]

    // Within one level, !important declarations are resolved before the rest.
    const active = new Set<CdpProperty>()
    for (const important of [true, false]) {
      for (const { style } of blocks) {
        // The last declaration of a block wins over earlier ones.
        for (const p of [...declarations(style)].reverse()) {
          if (!usable(p) || !valid(p) || !!p.important !== important) continue
          const free = longhands(p).filter((name) => !won.has(name))
          if (free.length === 0) continue
          free.forEach((name) => won.add(name))
          active.add(p)
        }
      }
    }

    for (const { match, style } of blocks) {
      const list = declarations(style)
        .filter(usable)
        .map((p): Declaration => ({
          name: p.name,
          value: p.value,
          important: !!p.important,
          status: p.disabled ? 'disabled' : p.parsedOk === false ? 'invalid' : active.has(p) ? 'active' : 'overridden'
        }))
      if (list.length === 0) continue
      result.push({ ...describe(match, sheetName, original), inherited, declarations: list })
    }
  })
  return result
}

function describe(match: CdpRuleMatch | undefined, sheetName: (id: string) => string, original?: Original) {
  if (!match) return { selector: 'element.style', specificity: '', source: '', media: '' }
  const { rule } = match
  const selector = rule.selectorList.selectors[match.matchingSelectors[0] ?? 0]!
  const s = selector.specificity
  const file = rule.styleSheetId ? sheetName(rule.styleSheetId) : ''
  return {
    selector: rule.selectorList.selectors.map((x) => x.text).join(', '),
    specificity: s ? `${s.a},${s.b},${s.c}` : '',
    source: rule.origin === 'user-agent' ? 'user agent' : (rule.styleSheetId && original?.(rule.styleSheetId, selector.range?.startLine ?? 0, selector.range?.startColumn ?? 0)) || (file && `${file}:${(selector.range?.startLine ?? 0) + 1}`),
    media: rule.media?.map((m) => m.text).join(' and ') ?? '',
    ...(rule.origin === 'regular' && rule.styleSheetId && { sheet: rule.styleSheetId })
  }
}

export function toTree(node: CdpNode): TreeNode[] {
  const children = () => (node.children ?? []).flatMap(toTree)
  if (node.nodeType === 9) return children()
  if (node.nodeType === 3) {
    const text = node.nodeValue?.trim()
    return text ? [{ id: node.backendNodeId, tag: '', text: text.slice(0, 200), attributes: [], children: [] }] : []
  }
  if (node.nodeType !== 1) return []
  const raw = node.attributes ?? []
  const attributes = Array.from({ length: raw.length / 2 }, (_, i): [string, string] => [raw[i * 2]!, raw[i * 2 + 1]!])
  return [{ id: node.backendNodeId, tag: node.localName ?? node.nodeName, attributes, children: children() }]
}

export function pathTo(nodes: TreeNode[], id: number): number[] | null {
  for (const node of nodes) {
    if (node.id === id) return [id]
    const below = pathTo(node.children, id)
    if (below) return [node.id, ...below]
  }
  return null
}
