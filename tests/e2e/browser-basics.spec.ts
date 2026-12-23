import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')
let server: Server
let site: string
let dir: string
let app: ElectronApplication
let ui: Page

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'qoinvo-basics-'))
  writeFileSync(join(dir, 'local.html'), '<title>Archivo local</title>')
  server = createServer((q, res) => {
    if (q.url === '/big') {
      // Never finishes, so it can be paused and cancelled.
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename=big.bin', 'content-length': '1000000' })
      return void res.write(Buffer.alloc(1000))
    }
    res.setHeader('content-type', 'text/html; charset=utf-8')
    res.end('<title>Uno</title><body style="margin:0"><p style="margin:0;font-size:40px">palabra</p><a href="/big">bajar</a>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: join(dir, 'profile') } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab')).toHaveText(['Uno'])
})
test.afterAll(async () => {
  await app.close()
  server.closeAllConnections()
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

const state = () => ui.evaluate(() => (window as unknown as { browser: { getState(): Promise<{ activeId: number; tabs: { id: number; title: string }[] }> } }).browser.getState())
const activeIndex = async (): Promise<number> => {
  const s = await state()
  return s.tabs.findIndex((t) => t.id === s.activeId)
}
const menuClick = (accelerator: string) =>
  app.evaluate(({ Menu }, accelerator) => {
    const all = (items: Electron.MenuItem[]): Electron.MenuItem[] => items.flatMap((i) => [i, ...all(i.submenu?.items ?? [])])
    all(Menu.getApplicationMenu()!.items).find((i) => i.accelerator === accelerator)!.click()
  }, accelerator)

test('Ctrl+1…9 pick a tab and Ctrl+O opens a local file', async () => {
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [file] })) as never
  }, join(dir, 'local.html'))
  await menuClick('CmdOrCtrl+O')
  await expect(ui.getByRole('tab')).toHaveText(['Uno', 'Archivo local'])
  await menuClick('CmdOrCtrl+1')
  await expect.poll(activeIndex).toBe(0)
  await menuClick('CmdOrCtrl+9')
  await expect.poll(activeIndex).toBe(1)
  await menuClick('CmdOrCtrl+1')
})

test('the context menu searches the selected text and saves links', async () => {
  const labels = await app.evaluate(async ({ Menu, webContents }, site) => {
    const page = webContents.getAllWebContents().find((c) => c.getURL() === site)!
    const g = globalThis as unknown as { menu: Electron.Menu }
    Menu.prototype.popup = function (this: Electron.Menu) { g.menu = this }
    await page.executeJavaScript('getSelection().selectAllChildren(document.querySelector("p"))')
    page.focus()
    for (const type of ['mouseDown', 'mouseUp'] as const) page.sendInputEvent({ type, x: 30, y: 25, button: 'right', clickCount: 1 })
    await new Promise((resolve) => setTimeout(resolve, 500))
    return g.menu.items.map((i) => i.label)
  }, site)
  expect(labels).toEqual(expect.arrayContaining(['Buscar «palabra»', 'Imprimir']))
})

test('a download can be paused, resumed and cancelled', async () => {
  await app.evaluate(({ session }, out) => session.defaultSession.on('will-download', (_e, item) => item.setSavePath(out)), join(dir, 'big.bin'))
  await ui.getByLabel('Dirección').fill(`${site}big`)
  await ui.getByLabel('Dirección').press('Enter')
  await menuClick('CmdOrCtrl+J')
  await ui.getByRole('button', { name: 'Pausar' }).click()
  await expect(ui.getByText(/En pausa/)).toBeVisible()
  await ui.getByRole('button', { name: 'Reanudar' }).click()
  await expect(ui.getByText(/En pausa/)).toBeHidden()
  await ui.getByRole('button', { name: 'Cancelar' }).click()
  await expect(ui.getByText('Cancelada').first()).toBeVisible()
})
