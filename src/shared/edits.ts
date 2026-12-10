export interface Edit {
  node: number
  property: string
  /** Inline value before and after; empty means "not set". */
  before: string
  after: string
}

export interface History {
  done: Edit[]
  undone: Edit[]
}

export interface Change {
  node: number
  property: string
  value: string
}

export const EMPTY: History = { done: [], undone: [] }

export const apply = (history: History, edit: Edit): History => ({ done: [...history.done, edit], undone: [] })

export function undo({ done, undone }: History): [History, Change | null] {
  const edit = done.at(-1)
  if (!edit) return [{ done, undone }, null]
  return [{ done: done.slice(0, -1), undone: [...undone, edit] }, { node: edit.node, property: edit.property, value: edit.before }]
}

export function redo({ done, undone }: History): [History, Change | null] {
  const edit = undone.at(-1)
  if (!edit) return [{ done, undone }, null]
  return [{ done: [...done, edit], undone: undone.slice(0, -1) }, { node: edit.node, property: edit.property, value: edit.after }]
}

/** Net temporary changes of one element: [property, value]. */
export function current({ done }: History, node: number): [string, string][] {
  const first = new Map<string, string>()
  const last = new Map<string, string>()
  for (const edit of done.filter((e) => e.node === node)) {
    if (!first.has(edit.property)) first.set(edit.property, edit.before)
    last.set(edit.property, edit.after)
  }
  return [...last].filter(([property, value]) => value !== first.get(property) && value !== '')
}

export function toCss(selector: string, declarations: [string, string][]): string {
  return `${selector} {\n${declarations.map(([p, v]) => `  ${p}: ${v};\n`).join('')}}\n`
}
