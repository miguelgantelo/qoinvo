import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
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

test('view source opens a tab, save page writes the file, zoom is remembered per site', async () => {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Fuente</title><p>marca-unica</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const file = join(dir, 'pagina.html')
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    await ui.getByLabel('Dirección').fill(site)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Fuente' })).toBeVisible()

    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath })
    }, file)
    await ui.evaluate(() => window.browser.run({ type: 'savePage' }))
    await expect.poll(() => existsSync(file)).toBe(true)
    expect(readFileSync(file, 'utf8')).toContain('marca-unica')

    await app.evaluate(({ Menu }) => {
      for (const menu of Menu.getApplicationMenu()!.items) for (const item of menu.submenu?.items ?? []) if (item.label === 'Acercar') item.click()
    })
    const levels = () => app.evaluate(({ webContents }) => webContents.getAllWebContents().filter((c) => c.getType() === 'window' && c.getURL().startsWith('http://127.0.0.1')).map((c) => c.getZoomLevel()))
    await expect.poll(levels).toContain(0.5)
    await ui.evaluate(() => window.browser.run({ type: 'duplicate', id: 1 }))
    await expect.poll(async () => (await levels()).filter((l) => l === 0.5).length).toBe(2)

    await ui.evaluate(() => window.browser.run({ type: 'viewSource' }))
    await expect.poll(async () => (await state()).tabs.some((t) => t.url.startsWith('view-source:'))).toBe(true)
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('chosen colours restyle the interface and survive a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await ui.getByRole('button', { name: 'Azul' }).click()
    await expect.poll(() => ui.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))).toContain('#2f6fa8')
    await expect(ui.getByRole('button', { name: 'Azul' })).toHaveAttribute('aria-pressed', 'true')

    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    await expect.poll(() => ui.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))).toContain('#2f6fa8')

    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await ui.getByRole('button', { name: 'Verde (por defecto)' }).click()
    await expect.poll(() => ui.evaluate(() => document.documentElement.style.getPropertyValue('--accent'))).toBe('')
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a popup opened from a private tab is private too, and permission checks are denied by default', async () => {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Origen</title><p>hola</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    await ui.evaluate(() => window.browser.run({ type: 'newPrivate' }))
    await ui.getByLabel('Dirección').fill(site)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Origen' })).toBeVisible()

    await app.evaluate(async ({ webContents }, url) => {
      const page = webContents.getAllWebContents().find((w) => w.getType() === 'window' && w.getURL() === url)
      // Popups need a real click or key press first.
      page!.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' })
      await new Promise((resolve) => setTimeout(resolve, 200))
      await page!.executeJavaScript(`window.open(${JSON.stringify(url + 'popup')})`, true)
    }, site)
    await expect.poll(async () => (await state()).tabs.length).toBe(3)
    expect((await state()).tabs.filter((t) => t.url.endsWith('/popup')).every((t) => t.private)).toBe(true)

    // Nothing was ever allowed, so a silent permission query answers "denied".
    const geo = await app.evaluate(async ({ webContents }, url) => {
      const page = webContents.getAllWebContents().find((w) => w.getType() === 'window' && w.getURL() === url)
      return page!.executeJavaScript(`navigator.permissions.query({ name: 'geolocation' }).then((p) => p.state)`)
    }, site)
    expect(geo).toBe('denied')
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the back/forward list and pinned tabs survive a restart', async () => {
  const server = createServer((req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(`<title>Pagina ${req.url}</title><p>${req.url}</p>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    for (const path of ['/uno', '/dos', '/tres']) {
      await ui.getByLabel('Dirección').fill(site + path)
      await ui.getByLabel('Dirección').press('Enter')
      await expect(ui.getByRole('tab', { name: `Pagina ${path}` })).toBeVisible()
    }
    const first = ((await ui.evaluate(() => window.browser.getState())) as State).tabs[0]!
    await ui.evaluate((id) => window.browser.run({ type: 'pin', id }), first.id)
    await expect.poll(async () => ((await ui.evaluate(() => window.browser.getState())) as State).tabs[0]?.pinned).toBe(true)

    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    await expect(ui.getByRole('tab', { name: 'Pagina /tres' })).toBeVisible()
    expect((await state()).tabs[0]?.pinned).toBe(true)

    await ui.evaluate(() => window.browser.run({ type: 'back' }))
    await expect(ui.getByRole('tab', { name: 'Pagina /dos' })).toBeVisible()
    await ui.evaluate(() => window.browser.run({ type: 'back' }))
    await expect(ui.getByRole('tab', { name: 'Pagina /uno' })).toBeVisible()
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('tabs can be put in colour groups, which survive a restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    await ui.evaluate(() => window.browser.run({ type: 'new' }))
    await expect.poll(async () => (await state()).tabs.length).toBe(2)
    const [a, b] = (await state()).tabs
    await ui.evaluate((id) => window.browser.run({ type: 'group', id, group: 'verde' }), a!.id)
    await ui.evaluate((id) => window.browser.run({ type: 'group', id, group: 'no-existe' }), b!.id)
    await expect.poll(async () => (await state()).tabs.map((t) => t.group)).toEqual(['verde', undefined])
    await expect(ui.locator('[data-group="verde"]')).toHaveCount(1)

    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    await expect.poll(async () => (await state()).tabs.map((t) => t.group)).toEqual(['verde', undefined])
    await ui.evaluate((id) => window.browser.run({ type: 'group', id, group: '' }), a!.id)
    await expect.poll(async () => (await state()).tabs[0]?.group).toBeUndefined()
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
