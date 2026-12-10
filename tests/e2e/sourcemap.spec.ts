import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')
// The compiled rule is on line 2 of the CSS; the map says it was written on line 7 of src/theme.scss.
const MAP = { version: 3, sources: ['src/theme.scss'], names: [], mappings: 'AAAA;AAMA' }
const CSS = `body { margin: 0 }\n#box { color: rgb(0, 0, 255) }\n/*# sourceMappingURL=data:application/json;base64,${Buffer.from(JSON.stringify(MAP)).toString('base64')} */`

test('rules from compiled CSS point at the original file and line', async () => {
  const server = createServer((req, res) => {
    const css = req.url === '/site.css'
    res.setHeader('content-type', css ? 'text/css' : 'text/html')
    res.end(css ? CSS : '<title>Mapa</title><link rel="stylesheet" href="/site.css"><div id="box">hola</div>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.getByLabel('Dirección').fill(`127.0.0.1:${(server.address() as AddressInfo).port}`)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Mapa' })).toBeVisible()
    await ui.getByRole('button', { name: 'Inspeccionar elementos' }).click()
    const inspector = ui.getByRole('complementary', { name: 'Inspector de elementos' })
    await inspector.getByRole('tree').getByRole('button', { name: /id="box"/ }).click()
    // The map is read asynchronously: wait for it by reselecting until the original name shows.
    await expect(async () => {
      await inspector.getByRole('tree').getByRole('button', { name: /id="box"/ }).click()
      await expect(inspector.getByRole('region', { name: '#box' })).toContainText('theme.scss:7', { timeout: 500 })
    }).toPass({ timeout: 8000 })
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the class list of the selected element can be edited live', async () => {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Clases</title><div id="box" class="p-2 text-sm">hola</div>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.getByLabel('Dirección').fill(`127.0.0.1:${(server.address() as AddressInfo).port}`)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Clases' })).toBeVisible()
    await ui.getByRole('button', { name: 'Inspeccionar elementos' }).click()
    const inspector = ui.getByRole('complementary', { name: 'Inspector de elementos' })
    await inspector.getByRole('tree').getByRole('button', { name: /id="box"/ }).click()
    await inspector.getByRole('button', { name: 'Editar', exact: true }).click()
    const field = inspector.getByLabel(/^Clases/)
    await expect(field).toHaveValue('p-2 text-sm')
    await field.fill('p-4 font-bold')
    await field.press('Enter')
    await expect
      .poll(() =>
        app.evaluate(({ webContents }) => {
          const page = webContents.getAllWebContents().find((w) => w.getType() === 'window' && w.getURL().startsWith('http'))
          return page!.executeJavaScript('document.getElementById("box").className')
        })
      )
      .toBe('p-4 font-bold')
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
