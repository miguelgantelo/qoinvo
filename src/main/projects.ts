import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import type { GitStatus, Preview, Project, SheetSource } from '../shared/services'
import { editCss, lineDiff, replaceOnce, type CssEdit } from '../shared/source'
import type { Store } from './store'
import { tr } from '../shared/i18n'

const exec = promisify(execFile)
const fingerprint = ({ file, before, after }: Preview): string => createHash('sha256').update(JSON.stringify([file, before, after])).digest('hex')
const SECRET = /^(\.env|\.npmrc|\.netrc|\.pypirc|\.git-credentials|\.dev\.vars|id_(rsa|dsa|ecdsa|ed25519)|credentials(\.json)?$)|\.(pem|key|p12|pfx)$/i
/** Keys that make git run a program. From the repository's own config they are attacker input: an unzipped folder carries its .git/config. */
const RUNS_A_PROGRAM = /^(filter\..+\.(clean|smudge|process)|gpg(\..+)?\.program|gpg\.ssh\.defaultkeycommand|hook\..+\.command)$/i
const GPG_DEFAULTS: Record<string, string> = { 'gpg.program': 'gpg', 'gpg.openpgp.program': 'gpg', 'gpg.ssh.program': 'ssh-keygen', 'gpg.x509.program': 'gpgsm' }
/** Always off, whatever the config says: hooks, file watcher, lazy fetches. */
const SAFE_GIT: [string, string][] = [['core.fsmonitor', 'false'], ['core.hooksPath', '/dev/null'], ['log.showSignature', 'false'], ['protocol.allow', 'never']]
const SKIP = new Set(['node_modules', '.git', 'dist', 'out', 'build', '.next', '.nuxt', 'coverage'])
const OUTPUT_LIMIT = 100_000
const FILE_LIMIT = 2_000

/** One open project: its files, development command and git repository. */
export class Projects {
  private root = ''
  private child: ChildProcess | null = null
  private output = ''
  /** Fingerprints of the previews this process produced: only those can be written to disk. */
  private previews = new Set<string>()

  constructor(private readonly store: Store) {}

  list = (): Project[] => this.store.get<Project[]>('projects', [])

  open(path: string): Project {
    const root = realpathSync(path)
    if (!statSync(root).isDirectory()) throw new Error(tr('No es una carpeta'))
    this.stop()
    this.root = root
    this.output = ''
    const project = this.list().find((p) => p.path === root) ?? { path: root, url: '', command: guessCommand(root) }
    this.save(project)
    return project
  }

  save(project: Project): void {
    const clean = { path: String(project.path), url: String(project.url), command: String(project.command) }
    this.store.set('projects', [clean, ...this.list().filter((p) => p.path !== clean.path)].slice(0, 15))
  }

  close(): void {
    this.stop()
    this.root = ''
  }

  /** Resolves a path and refuses anything outside the open project, symlinks included. */
  private inside(file: string): string {
    if (!this.root) throw new Error(tr('No hay ningún proyecto abierto'))
    // Checked before touching the disk: a path outside the project must not even be looked up.
    const full = realpathSync(this.allowed(resolve(this.root, file)))
    return this.allowed(full)
  }

  /** The rules on the path itself, which also apply to files that no longer exist. */
  private allowed(full: string): string {
    const rel = relative(this.root, full)
    if (rel.startsWith('..') || isAbsolute(rel)) throw new Error(tr('El archivo está fuera del proyecto'))
    // Writing there could plant hooks that git later executes. Any case: macOS and Windows ignore it.
    if (rel.toLowerCase().split(sep).includes('.git')) throw new Error(tr('Se rechaza tocar los archivos internos de git'))
    if (SECRET.test(basename(full))) throw new Error(tr('Se rechaza abrir un archivo que puede contener secretos'))
    return full
  }

  listFiles(): string[] {
    if (!this.root) return []
    const found: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (found.length >= FILE_LIMIT) return
        if (entry.isDirectory() && !SKIP.has(entry.name)) walk(join(dir, entry.name))
        else if (entry.isFile() && !SECRET.test(entry.name)) found.push(relative(this.root, join(dir, entry.name)))
      }
    }
    walk(this.root)
    return found.sort()
  }

  read(file: string): string {
    const full = this.inside(file)
    if (statSync(full).size > 300_000) throw new Error(tr('El archivo es demasiado grande'))
    return readFileSync(full, 'utf8')
  }

  /* Source editing */

  private sheetFile({ url, viteFile }: SheetSource): string {
    if (viteFile) return this.inside(viteFile.split('?')[0]!)
    const parsed = new URL(url)
    if (parsed.protocol === 'file:') return this.inside(fileURLToPath(parsed))
    if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) throw new Error(tr('La hoja de estilos no se sirve desde este equipo'))
    const path = decodeURIComponent(parsed.pathname).replace(/^\/+/, '')
    for (const dir of ['', 'public', 'src']) {
      try {
        return this.inside(join(dir, path))
      } catch {
        // Try the next conventional web root.
      }
    }
    throw new Error(tr('Ningún archivo del proyecto coincide con {path}', { path: parsed.pathname }))
  }

  previewCssEdit(source: SheetSource, edit: CssEdit): Preview {
    const full = this.sheetFile(source)
    if (extname(full) !== '.css') throw new Error(tr('Solo se puede editar CSS plano y módulos CSS, no {file}', { file: basename(full) }))
    const before = readFileSync(full, 'utf8')
    return this.preview(full, before, editCss(before, edit, full.endsWith('.module.css')))
  }

  previewReplace(file: string, search: string, replace: string): Preview {
    const before = this.read(file)
    return this.preview(this.inside(file), before, replaceOnce(before, search, replace))
  }

  private preview(full: string, before: string, after: string): Preview {
    const preview = { file: relative(this.root, full), before, after, diff: lineDiff(before, after) }
    this.previews.add(fingerprint(preview))
    return preview
  }

  apply(preview: Preview): void {
    const { file, before, after } = preview
    // The text to write must be exactly what was shown for approval, never something made up later.
    if (!this.previews.has(fingerprint(preview))) throw new Error(tr('Esa vista previa no existe; vuelve a previsualizar'))
    const full = this.inside(file)
    if (readFileSync(full, 'utf8') !== before) throw new Error(tr('El archivo cambió desde la vista previa; vuelve a previsualizar'))
    writeFileSync(full, after)
    this.previews.delete(fingerprint(preview))
  }

  /* Development command. ponytail: pipes, not a PTY; add node-pty if interactive tools are needed. */

  start(command: string): void {
    if (!this.root) throw new Error(tr('No hay ningún proyecto abierto'))
    this.stop()
    this.output = `$ ${command}\n`
    const child = spawn(command, { cwd: this.root, shell: true, detached: true })
    const add = (chunk: Buffer | string): void => {
      if (this.child === child) this.output = (this.output + String(chunk).replace(/\x1b\[[0-9;]*m/g, '')).slice(-OUTPUT_LIMIT)
    }
    child.stdout.on('data', add)
    child.stderr.on('data', add)
    child.on('error', (error) => add(`${error.message}\n`))
    child.on('close', (code) => {
      add(`\n[exited with code ${code}]\n`)
      if (this.child === child) this.child = null
    })
    this.child = child
  }

  stop(): void {
    // The process group includes whatever the shell started.
    if (this.child?.pid) {
      try {
        process.kill(-this.child.pid, 'SIGTERM')
      } catch {
        this.child.kill()
      }
    }
  }

  input(line: string): void {
    this.child?.stdin?.write(`${line}\n`)
  }

  commandOutput = () => ({ running: this.child !== null, output: this.output })

  /* Git */

  private async git(...args: string[]): Promise<string> {
    if (!this.root) throw new Error(tr('No hay ningún proyecto abierto'))
    const run = async (argv: string[], overrides: [string, string][]): Promise<string> => {
      // Overrides go through the environment: unlike "-c key=value" it cannot be fooled by a "=" inside a key.
      const env: NodeJS.ProcessEnv = { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_CONFIG_COUNT: String(overrides.length) }
      overrides.forEach(([key, value], i) => Object.assign(env, { [`GIT_CONFIG_KEY_${i}`]: key, [`GIT_CONFIG_VALUE_${i}`]: value }))
      return (await exec('git', argv, { cwd: this.root, env, maxBuffer: 5_000_000 })).stdout
    }
    // Reading the config runs nothing. The user's own global settings (git-lfs, signing) stay as they are.
    const listed = (await run(['config', '--show-scope', '--name-only', '-z', '--list'], SAFE_GIT).catch(() => '')).split('\0')
    const overrides = [...SAFE_GIT]
    for (let i = 0; i + 1 < listed.length; i += 2) {
      const [scope, key] = [listed[i]!, listed[i + 1]!]
      if ((scope !== 'local' && scope !== 'worktree') || !RUNS_A_PROGRAM.test(key)) continue
      overrides.push([key, GPG_DEFAULTS[key] ?? ''])
      if (key.startsWith('filter.')) overrides.push([key.replace(/[^.]+$/, 'required'), 'false'])
    }
    return run(args, overrides)
  }

  async gitStatus(): Promise<GitStatus | null> {
    try {
      const [head, ...lines] = (await this.git('status', '--porcelain=v1', '-b', '-uall', '--ignore-submodules=all')).split('\n').filter(Boolean)
      const log = await this.git('log', '--oneline', '-20').catch(() => '')
      return {
        branch: head!.replace(/^## (No commits yet on )?/, '').split('...')[0]!,
        files: lines.map((l) => ({ status: l.slice(0, 2).trim(), path: l.slice(3).replace(/^.* -> /, '') })),
        log: log.split('\n').filter(Boolean)
      }
    } catch {
      return null
    }
  }

  async gitDiff(file: string): Promise<string> {
    if (!this.root) throw new Error(tr('No hay ningún proyecto abierto'))
    this.allowed(resolve(this.root, file))
    const safe = ['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--ignore-submodules=all']
    // A folder name would drag every file under it into the diff, secrets included.
    const touched = (await this.git(...safe, '--relative', '--name-only', '-z', 'HEAD', '--', file).catch(() => '')).split('\0').filter(Boolean)
    for (const name of touched) this.allowed(resolve(this.root, name))
    const diff = await this.git(...safe, 'HEAD', '--', file).catch(() => '')
    return diff || `(no diff against HEAD for ${file}; it may be untracked)`
  }

  async gitCommit(files: string[], message: string): Promise<string> {
    if (!files.length || !message.trim()) throw new Error(tr('Selecciona archivos y escribe un mensaje'))
    await this.git('add', '--', ...files)
    return this.git('commit', '-m', message, '--', ...files)
  }
}

function guessCommand(root: string): string {
  try {
    const { scripts = {} } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    const name = ['dev', 'start', 'serve'].find((s) => s in scripts)
    return name ? `npm run ${name}` : ''
  } catch {
    return ''
  }
}
