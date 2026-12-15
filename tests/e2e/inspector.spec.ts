import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

let server: Server
let site: string
let userData: string
let app: ElectronApplication
let ui: Page

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width"><title>Fixture</title>
<link rel="stylesheet" href="/site.css">
<body><div id="box" class="card"><span>inside</span></div></body>`
const CSS = `body { color: rgb(0, 128, 0); margin: 0 }
.card { width: 200px; padding: 10px; display: flex }
#box { width: 300px; colr: red }`

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')
const inspector = () => ui.getByRole('complementary', { name: 'Inspector de elementos' })
const treeItem = (text: string) => inspector().getByRole('tree').getByRole('button', { name: new RegExp(text) })

async function open(): Promise<void> {
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab')).toHaveText(['Fixture'])
  await ui.getByRole('button', { name: 'Inspeccionar elementos' }).click()
  await expect(treeItem('id="box"')).toBeVisible()
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const css = req.url === '/site.css'
    res.setHeader('content-type', css ? 'text/css' : 'text/html')
    res.end(css ? CSS : PAGE)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  site = `127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => server.close())

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
})

test.afterEach(async () => {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
})

test('selecting in the tree shows box, rules, specificity, sources and overrides', async () => {
  await open()
  await treeItem('id="box"').click()

  const layout = inspector().getByLabel('Disposición')
  await expect(layout).toContainText('320 × ')
  await expect(layout.locator('[data-box="padding"]')).toHaveAttribute('data-values', '10 10 10 10')
  await expect(layout).toContainText('flex')

  const id = inspector().getByRole('region', { name: '#box' })
  await expect(id).toContainText('(1,0,0)')
  await expect(id).toContainText('site.css:3')
  await expect(id.locator('[data-status="invalid"]')).toContainText('colr')
  await expect(inspector().getByRole('region', { name: '.card' }).locator('[data-status="overridden"]')).toContainText('width: 200px')
  await expect(inspector().getByRole('region', { name: 'body', exact: true })).toContainText('heredada')

  await inspector().getByRole('button', { name: 'Calculados' }).click()
  await inspector().getByLabel('Filtrar propiedades').fill('color')
  await expect(inspector()).toContainText('color: rgb(0, 128, 0)')

  await inspector().getByLabel('Mostrar guías flex').check()
  await expect(inspector().getByRole('alert')).toHaveCount(0)
})

test('picking an element in the page locates it in the tree', async () => {
  await open()
  await expect(inspector()).toContainText('Haz clic en un elemento de la página')

  await app.evaluate(async ({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView
    const point = await view.webContents.executeJavaScript(
      '(() => { const r = document.querySelector("span").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()'
    )
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await view.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point })
    }
  })

  await expect(inspector().getByRole('treeitem', { selected: true }).last()).toContainText('<span>')
  await expect(inspector().getByLabel('Disposición')).toContainText('block')

  // Without touching the panel, a second click on the page selects another element.
  await app.evaluate(async ({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await view.webContents.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, x: 250, y: 20 })
    }
  })
  await expect(inspector().getByRole('treeitem', { selected: true }).last()).toContainText('id="box"')
})

test('the tree follows changes the page makes to its DOM and keeps the selection', async () => {
  await open()
  await treeItem('id="box"').click()
  await expect(inspector().getByRole('treeitem', { selected: true }).last()).toContainText('id="box"')
  await app.evaluate(async ({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView
    await view.webContents.executeJavaScript('document.getElementById("box").insertAdjacentHTML("afterend", "<p id=\\"late\\">added later</p>")')
  })
  await expect(treeItem('id="late"')).toBeVisible()
  await expect(inspector().getByRole('treeitem', { selected: true }).last()).toContainText('id="box"')
  await app.evaluate(async ({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView
    await view.webContents.executeJavaScript('document.getElementById("late").remove()')
  })
  await expect(treeItem('id="late"')).toHaveCount(0)
})

test('inspects the selected device viewport', async () => {
  await ui.getByRole('button', { name: 'Simulador de dispositivos' }).click()
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab')).toHaveText(['Fixture'])
  await expect
    .poll(() =>
      app.evaluate(({ webContents }) =>
        webContents.getAllWebContents().filter((c) => c.getType() === 'webview' && c.getTitle() === 'Fixture' && c.debugger.isAttached()).length
      )
    )
    .toBe(2)
  await ui.getByRole('button', { name: 'Inspeccionar elementos' }).click()
  await treeItem('<body').click()
  await expect(inspector().getByLabel('Disposición')).toContainText('390 × ')

  await ui.getByRole('group', { name: 'Elegir dispositivo' }).getByRole('button', { name: 'Tablet', exact: true }).click()
  await treeItem('<body').click()
  await expect(inspector().getByLabel('Disposición')).toContainText('768 × ')

  // Clicking inside the device picks the element, without touching the tree.
  await expect(inspector()).toContainText('Haz clic en un elemento de la página')
  // The pointer leaves the tree on its way to the page, ending the tree's hover highlight.
  await ui.mouse.move(5, 5)
  await app.evaluate(async ({ webContents }) => {
    for (const guest of webContents.getAllWebContents().filter((c) => c.getType() === 'webview')) {
      if ((await guest.executeJavaScript('innerWidth')) !== 768) continue
      const point = await guest.executeJavaScript(
        '(() => { const r = document.querySelector("span").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()'
      )
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await guest.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point })
      }
    }
  })
  await expect(inspector().getByRole('treeitem', { selected: true }).last()).toContainText('<span>')
})
