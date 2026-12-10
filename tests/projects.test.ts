import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Projects } from '../src/main/projects'

const store = () => {
  const data = new Map<string, unknown>()
  return { get: <T>(key: string, fallback: T) => (data.has(key) ? (data.get(key) as T) : fallback), set: (key: string, value: unknown) => void data.set(key, value), close: () => {} }
}

let dir: string
let outside: string
let projects: Projects

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'qoinvo-project-'))
  outside = mkdtempSync(join(tmpdir(), 'qoinvo-outside-'))
  writeFileSync(join(dir, 'a.css'), '.card {\n  color: red;\n}\n')
  writeFileSync(join(dir, 'b.css'), '.x { color: red }\n.x { color: blue }\n')
  writeFileSync(join(dir, '.env'), 'TOKEN=secret')
  writeFileSync(join(outside, 'secret.txt'), 'nope')
  mkdirSync(join(dir, '.git'))
  writeFileSync(join(dir, '.git', 'config'), '[core]')
  symlinkSync(join(outside, 'secret.txt'), join(dir, 'link.txt'))
  projects = new Projects(store() as never)
  projects.open(dir)
})

afterEach(() => {
  projects.close()
  rmSync(dir, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

describe('project file access', () => {
  it('refuses paths outside the project, symlinks out of it, git internals and secrets', () => {
    expect(() => projects.read(relative(dir, join(outside, 'secret.txt')))).toThrow(/fuera del proyecto/)
    expect(() => projects.read('link.txt')).toThrow(/fuera del proyecto/)
    expect(() => projects.read('.git/config')).toThrow(/git/)
    expect(() => projects.read('.env')).toThrow(/secretos/)
    expect(projects.listFiles()).toEqual(['a.css', 'b.css'])
  })
})

describe('writing to source', () => {
  const sheet = { url: 'http://localhost:5173/a.css', viteFile: '' }

  it('writes only a preview it produced, and only while the file is unchanged', () => {
    const preview = projects.previewCssEdit(sheet, { selector: '.card', media: '', changes: [['color', 'green']] })
    expect(preview.diff).toContain('+  color: green;')

    expect(() => projects.apply({ ...preview, after: 'body { display: none }' })).toThrow(/no existe/)
    expect(readFileSync(join(dir, 'a.css'), 'utf8')).toContain('red')

    writeFileSync(join(dir, 'a.css'), '.card { color: black }')
    expect(() => projects.apply(preview)).toThrow(/cambió/)

    writeFileSync(join(dir, 'a.css'), preview.before)
    projects.apply(preview)
    expect(readFileSync(join(dir, 'a.css'), 'utf8')).toBe(preview.after)
    expect(() => projects.apply(preview)).toThrow(/cambió|no existe/)
  })

  it('refuses ambiguous rules and files that are not plain CSS', () => {
    expect(() => projects.previewCssEdit({ url: 'http://localhost:5173/b.css', viteFile: '' }, { selector: '.x', media: '', changes: [['color', 'green']] })).toThrow(/2 reglas/)
    writeFileSync(join(dir, 'c.scss'), '.a { color: red }')
    expect(() => projects.previewCssEdit({ url: 'http://localhost:5173/c.scss', viteFile: '' }, { selector: '.a', media: '', changes: [['color', 'green']] })).toThrow(/CSS plano/)
  })

  it('does not write for stylesheets served from other machines', () => {
    expect(() => projects.previewCssEdit({ url: 'https://example.com/a.css', viteFile: '' }, { selector: '.card', media: '', changes: [['color', 'green']] })).toThrow(/este equipo/)
  })
})
