import postcss, { type Rule } from 'postcss'
import { tr } from './i18n'

export interface CssEdit {
  selector: string
  /** Media query text the rule sits in, empty at top level. */
  media: string
  changes: [string, string][]
}

export interface Proposal {
  file: string
  search: string
  replace: string
}

const normalize = (text: string): string => text.replace(/\s+/g, ' ').replace(/ ?([,>+~]) ?/g, '$1').trim()

function mediaOf(rule: Rule): string {
  const queries: string[] = []
  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
    if (node.type !== 'atrule') return '?'
    const at = node as unknown as { name: string; params: string }
    if (at.name !== 'media') return '?'
    queries.unshift(at.params)
  }
  return queries.join(' and ')
}

/** Sets declarations on exactly one rule, leaving the rest of the file untouched. */
export function editCss(css: string, edit: CssEdit, cssModule = false): string {
  // Vite names CSS module classes _name_hash_line.
  const selector = normalize(cssModule ? edit.selector.replace(/\._([\w-]+?)_[a-z0-9]{5}_\d+/g, '.$1') : edit.selector)
  const root = postcss.parse(css)
  const matches: Rule[] = []
  root.walkRules((rule) => {
    if (normalize(rule.selector) === selector && normalize(mediaOf(rule)) === normalize(edit.media)) matches.push(rule)
  })
  if (matches.length === 0) throw new Error(tr('No se encontró la regla "{selector}" en el archivo', { selector }))
  if (matches.length > 1) throw new Error(tr('{n} reglas coinciden con "{selector}"; no se adivina cuál', { n: matches.length, selector }))

  const rule = matches[0]!
  for (const [property, value] of edit.changes) {
    if (!/^-{0,2}[a-z][\w-]*$/i.test(property) || /[{};]/.test(value)) throw new Error(tr('Declaración no válida {property}: {value}', { property, value }))
    const existing = rule.nodes.filter((n) => n.type === 'decl' && n.prop === property).at(-1)
    if (existing?.type === 'decl') existing.value = value
    else {
      // Indent like the previous declaration, not like a trailing comment.
      const before = rule.nodes.findLast((n) => n.type === 'decl')?.raws.before
      rule.append(before === undefined ? { prop: property, value } : { prop: property, value, raws: { before } })
    }
  }
  return root.toString()
}

/** Minimal single-hunk diff: enough to review small edits. */
export function lineDiff(before: string, after: string): string {
  const a = before.split('\n')
  const b = after.split('\n')
  let start = 0
  while (start < a.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++
  return [
    `@@ line ${start + 1}`,
    ...a.slice(start, a.length - end).map((l) => `-${l}`),
    ...b.slice(start, b.length - end).map((l) => `+${l}`)
  ].join('\n')
}

export function parseProposals(reply: string): Proposal[] {
  const pattern = /```edit ([^\n]+)\n<<<<<<< SEARCH\n([\s\S]*?)\n=======\n([\s\S]*?)\n?>>>>>>> REPLACE\n```/g
  return [...reply.matchAll(pattern)].map((m) => ({ file: m[1]!.trim(), search: m[2]!, replace: m[3]! }))
}

export function replaceOnce(content: string, search: string, replace: string): string {
  const count = search ? content.split(search).length - 1 : 0
  if (count !== 1) throw new Error(tr('El texto buscado aparece {count} veces; debe aparecer exactamente una', { count }))
  return content.replace(search, () => replace)
}
