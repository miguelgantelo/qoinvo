import { test, expect, chromium } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The built app (npm run package, or electron-builder --dir), not the dev checkout. Skipped when it has not been built.
const binary = join(process.cwd(), 'release/linux-unpacked/qoinvo')

test.skip(process.platform !== 'linux' || !existsSync(binary), 'no unpacked Linux build in release/')

test('the packaged app starts, shows its interface and opens a page', async () => {
  const server = createServer((_q, res) => res.end('<title>empaquetado</title>hola')).listen(0, '127.0.0.1')
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  // The shipped binary ignores --inspect, so it is driven through Chromium's own debugging port.
  const child = spawn(binary, ['--no-sandbox', '--remote-debugging-port=9333'], { env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    const browser = await expect.poll(() => chromium.connectOverCDP('http://127.0.0.1:9333').then((b) => b, () => null), { timeout: 15000 }).not.toBeNull().then(() => chromium.connectOverCDP('http://127.0.0.1:9333'))
    const pages = () => browser.contexts().flatMap((c) => c.pages())
    await expect.poll(() => pages().some((p) => p.url().endsWith('renderer/index.html'))).toBe(true)
    const ui = pages().find((p) => p.url().endsWith('renderer/index.html'))!
    await expect(ui.getByRole('tablist', { name: 'Pestañas del navegador' })).toBeAttached()
    await ui.getByLabel('Dirección').fill(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'empaquetado' })).toBeVisible()
    // The strict CSP of production builds must not break the interface.
    const csp = await ui.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '')
    expect(csp.match(/script-src[^;]*/)?.[0] ?? '').not.toContain('unsafe-inline')
  } finally {
    child.kill()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the packaged binary cannot be used as a plain Node', () => {
  let out = ''
  try {
    out = execFileSync('timeout', ['8', binary, '--no-sandbox', '-e', "console.log('RAN-AS-NODE')"], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', DEVBROWSER_USER_DATA: mkdtempSync(join(tmpdir(), 'devbrowser-')) }, encoding: 'utf8', stdio: 'pipe' })
  } catch (error) {
    out = String((error as { stdout?: string }).stdout)
  }
  expect(out).not.toContain('RAN-AS-NODE')
})
