import { test, expect, _electron } from '@playwright/test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('imports a Chrome extension, runs it, bookmarks, and removes it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-ext-'))
  const source = join(dir, 'chrome', 'Default', 'Extensions', 'a'.repeat(32), '1.0_0')
  mkdirSync(join(source, '_metadata'), { recursive: true })
  writeFileSync(
    join(source, 'manifest.json'),
    JSON.stringify({ manifest_version: 3, name: 'Marker', version: '1.0', content_scripts: [{ matches: ['http://127.0.0.1/*'], js: ['mark.js'] }] })
  )
  writeFileSync(join(source, 'mark.js'), "document.title = 'marked by extension'")
  const server = createServer((_req, res) => res.end('<title>plain</title>hi')).listen(0)
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`

  const app = await _electron.launch({
    args: ['.'],
    env: { ...process.env, DEVBROWSER_USER_DATA: join(dir, 'profile'), DEVBROWSER_CHROME_DIR: join(dir, 'chrome') }
  })
  try {
    // firstWindow() may be a DevTools or helper window; take the interface itself.
    await expect.poll(() => app.windows().some((p) => p.url().endsWith('renderer/index.html'))).toBe(true)
    const ui = app.windows().find((p) => p.url().endsWith('renderer/index.html'))!
    await ui.getByRole('button', { name: 'Extensiones', exact: true }).click()
    const card = ui.getByRole('article', { name: 'Marker' })
    await card.getByRole('button', { name: 'Añadir' }).click()
    await expect(card.getByRole('button', { name: 'Quitar' })).toBeVisible()

    await ui.getByLabel('Dirección').fill(url)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'marked by extension' })).toBeVisible()

    await ui.getByRole('button', { name: 'Añadir a marcadores' }).click()
    await expect(ui.getByRole('navigation', { name: 'Marcadores' })).toContainText('marked by extension')

    await card.getByRole('button', { name: 'Quitar' }).click()
    await expect(card.getByRole('button', { name: 'Añadir' })).toBeVisible()
    await ui.getByRole('button', { name: 'Recargar (Ctrl+R)' }).click()
    await expect(ui.getByRole('tab', { name: 'plain' })).toBeVisible()
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
