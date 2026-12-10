import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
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
  server = createServer((_q, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Hostil</title><p>pagina</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  site = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
})
test.afterAll(() => server.close())
test.beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
})
test.afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true })
})

/** Runs code inside the first normal web page the browser has open, as the page's own scripts would. */
const inWebPage = (code: string) =>
  app.evaluate(({ webContents }, source) => {
    const page = webContents.getAllWebContents().find((w) => w.getType() === 'window' && w.getURL().startsWith('http'))
    return page!.executeJavaScript(source)
  }, code)

test('a web page gets no bridge, no Node and no way into the browser', async () => {
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab', { name: 'Hostil' })).toBeVisible()

  const exposed = await inWebPage(`({
    browser: typeof window.browser,
    require: typeof require,
    process: typeof process,
    ipc: typeof ipcRenderer,
    electron: typeof window.electron
  })`)
  expect(exposed).toEqual({ browser: 'undefined', require: 'undefined', process: 'undefined', ipc: 'undefined', electron: 'undefined' })
})

test('the privileged call only runs known services and never reaches Object internals', async () => {
  for (const method of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'doesNotExist']) {
    const outcome = await ui.evaluate((name) => window.browser.call(name as never).then(() => 'ran', (e: Error) => e.message), method)
    expect(outcome, method).toContain('No permitido')
  }
})

test('project files cannot be read when no project is open', async () => {
  const read = (file: string) => ui.evaluate((f) => window.browser.call('readFile', f).then(() => 'read', (e: Error) => e.message), file)
  expect(await read('/etc/passwd')).toContain('proyecto')
  expect(await read('../../../etc/passwd')).toContain('proyecto')
})

test('a guest webview cannot be given Node integration by the interface', async () => {
  await ui.evaluate((src) => {
    const view = document.createElement('webview')
    view.setAttribute('src', src)
    view.setAttribute('nodeintegration', 'true')
    view.setAttribute('webpreferences', 'nodeIntegration=yes,contextIsolation=no,sandbox=no')
    view.setAttribute('preload', 'file:///etc/passwd')
    view.setAttribute('partition', 'persist:evil')
    view.style.cssText = 'width:100px;height:100px;position:fixed;top:0;left:0'
    document.body.append(view)
  }, site)
  await expect
    .poll(() => app.evaluate(({ webContents }) => webContents.getAllWebContents().some((w) => w.getType() === 'webview')), { timeout: 8000 })
    .toBe(true)
  const probe = await app.evaluate(({ webContents }) => {
    const guest = webContents.getAllWebContents().find((w) => w.getType() === 'webview')!
    return guest.executeJavaScript('({ require: typeof require, process: typeof process })')
  })
  expect(probe).toEqual({ require: 'undefined', process: 'undefined' })
})
