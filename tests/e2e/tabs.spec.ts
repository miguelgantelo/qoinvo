import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { State } from '../../src/shared/ipc'

// 1x1 transparent PNG
const ICON = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
const PAGE = '<title>Con icono</title><link rel="icon" href="/icon.png"><p>hola</p>'
const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')

test('tabs show the site icon, can be muted, and a crashed page reports an error', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/icon.png') {
      res.setHeader('content-type', 'image/png')
      return res.end(ICON)
    }
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    await ui.getByLabel('Dirección').fill(site)
    await ui.getByLabel('Dirección').press('Enter')

    await expect.poll(async () => (await state()).tabs[0]?.favicon).toMatch(/^data:image\/png;base64,/)

    const id = (await state()).activeId
    await ui.evaluate((tab) => window.browser.run({ type: 'mute', id: tab }), id)
    await expect.poll(async () => (await state()).tabs[0]?.muted).toBe(true)
    await ui.evaluate((tab) => window.browser.run({ type: 'mute', id: tab }), id)
    await expect.poll(async () => (await state()).tabs[0]?.muted).toBe(false)

    await app.evaluate(({ webContents }) => {
      webContents.getAllWebContents().find((c) => c.getType() === 'window' && c.getURL().startsWith('http://127.0.0.1'))?.forcefullyCrashRenderer()
    })
    await expect.poll(async () => (await state()).tabs[0]?.error).toContain('cerró inesperadamente')
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('private tabs stay out of history and of the saved session', async () => {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Secreto</title><p>privado</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    await ui.evaluate(() => window.browser.run({ type: 'newPrivate' }))
    await expect.poll(async () => ((await ui.evaluate(() => window.browser.getState())) as State).tabs.some((t) => t.private)).toBe(true)
    await ui.getByLabel('Dirección').fill(site)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Secreto' })).toBeVisible()

    const history = (await ui.evaluate(() => window.browser.call('history'))) as { url: string }[]
    expect(history.some((h) => h.url.includes(site))).toBe(false)

    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    const tabs = ((await ui.evaluate(() => window.browser.getState())) as State).tabs
    expect(tabs.some((t) => t.url.includes(site))).toBe(false)
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
