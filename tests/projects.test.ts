import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

describe('a folder that came from somebody else', () => {
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  let marker: string

  beforeEach(() => {
    rmSync(join(dir, '.git'), { recursive: true })
    git('init', '-q')
    git('config', 'user.email', 'test@example.com')
    git('config', 'user.name', 'test')
    mkdirSync(join(dir, 'sub'))
    writeFileSync(join(dir, 'sub', '.env'), 'TOKEN=a')
    git('add', '-f', '.')
    git('commit', '-qm', 'first')
    writeFileSync(join(dir, 'sub', '.env'), 'TOKEN=b')
    writeFileSync(join(dir, 'a.css'), '.card { color: black }')
    marker = join(outside, 'ran')
    const run = `touch ${marker}; cat`
    git('config', 'core.fsmonitor', run)
    git('config', 'diff.external', run)
    git('config', 'diff.x.textconv', run)
    git('config', 'filter.a=b.clean', run)
    git('config', 'filter.a=b.required', 'true')
    git('config', 'commit.gpgsign', 'true')
    git('config', 'gpg.program', run)
    writeFileSync(join(dir, '.gitattributes'), '*.css filter=a=b diff=x\n')
    writeFileSync(join(dir, '.git', 'hooks', 'pre-commit'), `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 })
  })

  it('does not run what its git config or hooks ask for', async () => {
    expect((await projects.gitStatus())?.files.map((f) => f.path)).toContain('a.css')
    expect(await projects.gitDiff('a.css')).toContain('+.card')
    await projects.gitCommit(['a.css'], 'change').catch(() => {})
    expect(existsSync(marker)).toBe(false)
  })

  it('does not show secrets or outside files through the diff', async () => {
    await expect(projects.gitDiff('sub/.env')).rejects.toThrow(/secretos/)
    await expect(projects.gitDiff('sub')).rejects.toThrow(/secretos/)
    await expect(projects.gitDiff('../x')).rejects.toThrow(/fuera/)
    expect(await projects.gitDiff(':/')).not.toContain('TOKEN')
  })

  it('refuses .git in any case and more secret files', () => {
    writeFileSync(join(dir, '.git-credentials'), 'x')
    writeFileSync(join(dir, 'id_ecdsa'), 'x')
    writeFileSync(join(dir, 'credentials.ts'), 'x')
    expect(() => projects.read('.git-credentials')).toThrow(/secretos/)
    expect(() => projects.read('id_ecdsa')).toThrow(/secretos/)
    expect(projects.read('credentials.ts')).toBe('x')
    mkdirSync(join(dir, '.GIT'), { recursive: true })
    writeFileSync(join(dir, '.GIT', 'x'), 'x')
    expect(() => projects.read('.GIT/x')).toThrow(/internos de git/)
  })
})
