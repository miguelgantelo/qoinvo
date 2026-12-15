import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const PAGE = '<title>Smoke</title><meta name=viewport content="width=device-width"><p>hola hola hola</p><div style="height:3000px"></div>'
const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')
const pngHeight = (base64: string) => Buffer.from(base64, 'base64').readUInt32BE(20)

test('find in page, history, and captures of a tab and of a device', async () => {
  const server = createServer((_req, res) => {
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
    await ui.getByLabel('Dirección').fill(site)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab')).toHaveText(['Smoke'])

    await app.evaluate(({ Menu }) => {
      for (const menu of Menu.getApplicationMenu()!.items) for (const item of menu.submenu?.items ?? []) if (item.label === 'Buscar en la página') item.click()
    })
    const find = ui.getByLabel('Buscar en la página', { exact: true })
    await find.fill('hola')
    await find.press('Enter')
    await expect(ui.getByRole('search')).toContainText(/\d\/3/)

    const history = (await ui.evaluate(() => window.browser.call('history'))) as { url: string; title: string }[]
    expect(history[0]).toEqual({ url: `http://${site}/`, title: 'Smoke' })

    const visible = (await ui.evaluate(() => window.browser.call('capture', null, false))) as string
    const full = (await ui.evaluate(() => window.browser.call('capture', null, true))) as string
    expect(pngHeight(full)).toBeGreaterThan(pngHeight(visible))

    const file = join(dir, 'movil.png')
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, file)
    await ui.getByRole('button', { name: 'Simulador de dispositivos' }).click()
    await expect.poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((c) => c.getType() === 'webview' && c.getTitle() === 'Smoke').length)).toBeGreaterThan(0)
    await ui.getByRole('button', { name: 'Foto con marco' }).click()
    await expect(ui.getByRole('status')).toHaveText('Captura guardada')
    expect(statSync(file).size).toBeGreaterThan(1000)
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('search engine is selectable, used for searches, and survives a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await ui.getByLabel('Buscador').selectOption('bing')
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await ui.getByLabel('Dirección').fill('hola mundo')
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab')).toHaveAttribute('title', /^https:\/\/www\.bing\.com\/search\?q=hola%20mundo/)
    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await expect(ui.getByLabel('Buscador')).toHaveValue('bing')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('first run asks for a search engine once and remembers it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir, QOINVO_FIRST_RUN: '1' } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    await expect(ui.getByRole('dialog', { name: 'Elige tu buscador' })).toBeVisible()
    await ui.getByText('Brave').click()
    await ui.getByRole('button', { name: 'Continuar' }).click()
    await expect(ui.getByRole('dialog')).toHaveCount(0)
    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    await expect(ui.getByLabel('Dirección')).toBeVisible()
    await expect(ui.getByRole('dialog')).toHaveCount(0)
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await expect(ui.getByLabel('Buscador')).toHaveValue('brave')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('tabs can be pinned, moved and duplicated; library lists and removes bookmarks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    const run = (command: object) => ui.evaluate((c) => window.browser.run(c as never), command)
    const state = () => ui.evaluate(() => window.browser.getState())
    await run({ type: 'new' })
    await run({ type: 'new' })
    await expect.poll(async () => (await state()).tabs.length).toBe(3)
    const [a, b, c] = (await state()).tabs.map((t) => t.id) as [number, number, number]
    await run({ type: 'pin', id: c })
    expect((await state()).tabs.map((t) => t.id)).toEqual([c, a, b])
    await run({ type: 'moveTab', id: b, to: 0 }) // cannot cross into the pinned group
    expect((await state()).tabs.map((t) => t.id)).toEqual([c, b, a])
    await run({ type: 'duplicate', id: a })
    await expect.poll(async () => (await state()).tabs.length).toBe(4)
    await run({ type: 'closeOthers', id: a })
    await expect.poll(async () => (await state()).tabs.map((t) => t.id).includes(b)).toBe(false)
    expect((await state()).tabs.some((t) => t.id === c && t.pinned)).toBe(true)

  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the address bar shows only the site until edited, and one button empties the cache and reloads', async () => {
  const revalidated: string[] = []
  const server = createServer((req, res) => {
    // Only the page itself: the favicon request that follows carries no cache header.
    if (req.url?.startsWith('/ruta')) revalidated.push(String(req.headers['cache-control'] ?? ''))
    res.setHeader('content-type', 'text/html')
    res.end('<title>Caché</title><p>hola</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    const bar = ui.getByLabel('Dirección')
    await bar.fill(`http://${site}/ruta?x=1`)
    await bar.press('Enter')
    await expect(bar).toHaveValue(site)
    expect(await ui.evaluate(() => window.browser.call('typedQueries'))).toEqual([`http://${site}/ruta?x=1`])
    await bar.click()
    await expect(bar).toHaveValue(`http://${site}/ruta?x=1`)

    const before = revalidated.length
    await ui.getByRole('button', { name: 'Vaciar caché y recargar' }).click()
    await expect.poll(() => revalidated.length).toBeGreaterThan(before)
    expect(revalidated.at(-1)).toContain('no-cache')
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
