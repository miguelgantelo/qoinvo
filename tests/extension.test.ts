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
    const settings: Record<string, unknown> = { path: fake, url: 'http://localhost:9', detectPort: false, openOnDebug: false, language: 'auto' }
    const fakeVscode = {
      workspace: { getConfiguration: () => ({ get: (key: string) => settings[key] }) },
      window: {
        createOutputChannel: () => ({ appendLine: () => {}, dispose: () => {} }),
        createStatusBarItem: () => ({ show: () => {}, dispose: () => {} }),
        setStatusBarMessage: () => {},
        showErrorMessage: vi.fn(),
        showInputBox: async () => undefined
      },
      env: { language: 'en' },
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

describe('extension translations', () => {
  const dir = 'vscode-extension'
  const LOCALES = ['es', 'gl', 'fr', 'de', 'it', 'pt-br', 'zh-cn', 'hi', 'ru']
  const read = (file: string): Record<string, string> => JSON.parse(readFileSync(`${dir}/${file}`, 'utf8'))
  const slots = (text: string): string => [...text.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join()
  const manifestKeys = [...readFileSync(`${dir}/package.json`, 'utf8').matchAll(/"%([\w.]+)%"/g)].map((m) => m[1]!)
  const runtimeKeys = [...readFileSync(`${dir}/extension.js`, 'utf8').matchAll(/\btr\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]!.replace(/\\"/g, '"'))

  it('every manifest and runtime text is translated into every language with the same {slots}', () => {
    expect(manifestKeys.length).toBeGreaterThan(5)
    expect(runtimeKeys.length).toBe(3)
    const base = read('package.nls.json')
    expect(Object.keys(base).sort()).toEqual([...new Set(manifestKeys)].sort())
    for (const locale of LOCALES) {
      const nls = read(`package.nls.${locale}.json`)
      expect(Object.keys(nls).sort(), locale).toEqual(Object.keys(base).sort())
      for (const key of Object.keys(base)) expect(nls[key]!.trim(), `${locale} ${key}`).not.toBe('')
      const bundle = read(`l10n/bundle.l10n.${locale}.json`)
      expect(Object.keys(bundle).sort(), locale).toEqual([...runtimeKeys].sort())
      for (const key of runtimeKeys) expect(slots(bundle[key]!), `${locale} ${key}`).toBe(slots(key))
    }
  })

  it('picks the language from the setting, or from the editor when it is "auto", and falls back to English', () => {
    const text = 'Qoinvo: not an http(s) URL: {0}'
    expect(lib.translate('auto', 'es', text, ['x'])).toBe('Qoinvo: no es una URL http(s): x')
    expect(lib.translate('de', 'es', text, ['x'])).toBe('Qoinvo: keine http(s)-URL: x')
    expect(lib.translate('auto', 'pt', text, ['x'])).toBe('Qoinvo: não é uma URL http(s): x')
    expect(lib.translate('auto', 'zh-cn', text, ['x'])).toContain('http(s)')
    expect(lib.translate('auto', 'ja', text, ['x'])).toBe('Qoinvo: not an http(s) URL: x')
    expect(lib.translate('auto', 'es', 'unknown {0}', ['y'])).toBe('unknown y')
  })

  it('offers exactly the languages it has files for', () => {
    const setting = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8')).contributes.configuration.properties['qoinvo.language']
    expect(setting.enum.filter((id: string) => id !== 'auto').sort()).toEqual([...LOCALES, 'en'].sort())
  })
})
