import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const lib = require('../vscode-extension/lib.js')

describe('executable lookup', () => {
  it('lists the install locations of each platform', () => {
    expect(lib.knownLocations('win32', { LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, '')).toEqual(['C:\\Users\\a\\AppData\\Local\\Programs\\Qoinvo\\Qoinvo.exe'])
    expect(lib.knownLocations('darwin', {}, '/Users/a')).toContain('/Applications/Qoinvo.app/Contents/MacOS/Qoinvo')
    expect(lib.knownLocations('linux', {}, '/home/a')).toContain('/home/a/.local/bin/qoinvo')
  })

  it('prefers the configured path, then the first location that exists, then PATH', () => {
    expect(lib.findExecutable('/custom/q', () => false, ['/a'])).toBe('/custom/q')
    expect(lib.findExecutable('', (file: string) => file === '/b', ['/a', '/b'])).toBe('/b')
    expect(lib.findExecutable('', () => false, ['/a'])).toBe('qoinvo')
  })
})

describe('url handling', () => {
  it('accepts only http(s) URLs', () => {
    expect(lib.isWebUrl('http://localhost:3000')).toBe(true)
    expect(lib.isWebUrl('file:///etc/passwd')).toBe(false)
    expect(lib.isWebUrl('javascript:alert(1)')).toBe(false)
  })

  it('keeps the configured port when it answers and falls back to a common one when it does not', async () => {
    const only = (...open: number[]) => async (port: number) => open.includes(port)
    expect(await lib.resolveDevUrl('http://localhost:3000', only(3000, 5173))).toBe('http://localhost:3000/')
    expect(await lib.resolveDevUrl('http://localhost:3000', only(5173))).toBe('http://localhost:5173/')
    expect(await lib.resolveDevUrl('http://localhost:3000/app?x=1', only(5173))).toBe('http://localhost:5173/app?x=1')
    expect(await lib.resolveDevUrl('http://localhost:3000', only())).toBe('http://localhost:3000/')
  })

  it('never probes hosts other than localhost', async () => {
    const probe = vi.fn(async () => false)
    expect(await lib.resolveDevUrl('https://example.com/x', probe)).toBe('https://example.com/x')
    expect(probe).not.toHaveBeenCalled()
  })

  it('detects a really listening port', async () => {
    const server = createServer()
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }
    expect(await lib.isListening(port)).toBe(true)
    await new Promise((resolve) => server.close(resolve))
    expect(await lib.isListening(port)).toBe(false)
  })
})

describe('environment', () => {
  it('drops ELECTRON_RUN_AS_NODE and VSCODE_* but keeps the rest', () => {
    expect(lib.cleanEnv({ ELECTRON_RUN_AS_NODE: '1', VSCODE_PID: '5', PATH: '/bin', HOME: '/h' })).toEqual({ PATH: '/bin', HOME: '/h' })
  })
})

describe.skipIf(process.platform === 'win32')('extension commands', () => {
  it('starts the configured executable with the dev server URL and a clean environment', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'qoinvo-ext-'))
    const out = join(dir, 'out.txt')
    const fake = join(dir, 'fake-qoinvo')
    writeFileSync(fake, `#!/bin/sh\necho "$1" > ${out}\necho "run_as_node=$ELECTRON_RUN_AS_NODE vscode=$VSCODE_PID" >> ${out}\n`)
    chmodSync(fake, 0o755)

    const commands = new Map<string, () => unknown>()
    const settings: Record<string, unknown> = { path: fake, url: 'http://localhost:9', detectPort: false, openOnDebug: false }
    const fakeVscode = {
      workspace: { getConfiguration: () => ({ get: (key: string) => settings[key] }) },
      window: {
        createOutputChannel: () => ({ appendLine: () => {}, dispose: () => {} }),
        createStatusBarItem: () => ({ show: () => {}, dispose: () => {} }),
        setStatusBarMessage: () => {},
        showErrorMessage: vi.fn(),
        showInputBox: async () => undefined
      },
      StatusBarAlignment: { Left: 1 },
      commands: { registerCommand: (name: string, fn: () => unknown) => (commands.set(name, fn), { dispose: () => {} }) },
      debug: { onDidStartDebugSession: () => ({ dispose: () => {} }) }
    }
    const Module = require('node:module')
    const load = Module._load
    Module._load = (request: string, ...rest: unknown[]) => (request === 'vscode' ? fakeVscode : load(request, ...rest))
    process.env['ELECTRON_RUN_AS_NODE'] = '1'
    process.env['VSCODE_PID'] = '42'
    try {
      require('../vscode-extension/extension.js').activate({ subscriptions: [] })
      await commands.get('qoinvo.openDefault')!()
      for (let i = 0; i < 50 && !existsSync(out); i++) await new Promise((resolve) => setTimeout(resolve, 50))
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(readFileSync(out, 'utf8')).toBe('http://localhost:9/\nrun_as_node= vscode=\n')
    } finally {
      Module._load = load
      delete process.env['ELECTRON_RUN_AS_NODE']
      delete process.env['VSCODE_PID']
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
