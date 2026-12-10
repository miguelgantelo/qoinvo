import { test, expect, _electron as electron } from '@playwright/test'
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
  const app = await electron.launch({ executablePath: binary, args: ['--no-sandbox'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some((p) => p.url().endsWith('renderer/index.html'))).toBe(true)
    const ui = app.windows().find((p) => p.url().endsWith('renderer/index.html'))!
    await expect(ui.getByRole('tablist', { name: 'Pestañas del navegador' })).toBeAttached()
    await ui.getByLabel('Dirección').fill(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'empaquetado' })).toBeVisible()
    // The strict CSP of production builds must not break the interface.
    const csp = await ui.evaluate(() => document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content') ?? '')
    expect(csp).not.toContain("'unsafe-inline' 'self'")
    expect(csp.match(/script-src[^;]*/)?.[0] ?? '').not.toContain('unsafe-inline')
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
