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

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')

async function launch(): Promise<void> {
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  // Page views also appear as windows; wait for the app UI specifically.
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
}

/** State of the real page views, read from the main process. */
const views = () =>
  app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]!.contentView.children.map((child) => {
      const view = child as Electron.WebContentsView
      return { url: view.webContents.getURL(), visible: view.getVisible(), width: view.getBounds().width }
    })
  )

const visibleURLs = async () => (await views()).filter((v) => v.visible && v.width > 0).map((v) => v.url)

async function go(address: string): Promise<void> {
  await ui.getByLabel('Dirección').fill(address)
  await ui.getByLabel('Dirección').press('Enter')
}

test.beforeAll(async () => {
  server = createServer((req, res) => {
    const name = req.url === '/two' ? 'Page Two' : 'Page One'
    res.setHeader('content-type', 'text/html')
    res.end(`<title>${name}</title><h1>${name}</h1>`)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  site = `127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => server.close())

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  await launch()
})

test.afterEach(async () => {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
})

test('starts with one blank tab and no exposed Node in the UI', async () => {
  await expect(ui.getByRole('tab')).toHaveText(['Nueva pestaña'])
  expect(await ui.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined')
  expect(await visibleURLs()).toEqual([])
})

test('navigates, goes back and forward', async () => {
  await go(site)
  await expect(ui.getByRole('tab')).toHaveText(['Page One'])
  await expect.poll(visibleURLs).toEqual([`http://${site}/`])

  await go(`${site}/two`)
  await expect(ui.getByRole('tab')).toHaveText(['Page Two'])
  await ui.getByRole('button', { name: /^Atrás/ }).click()
  await expect(ui.getByRole('tab')).toHaveText(['Page One'])
  await ui.getByRole('button', { name: /^Adelante/ }).click()
  await expect(ui.getByRole('tab')).toHaveText(['Page Two'])
})

test('opens, switches and closes tabs', async () => {
  await go(site)
  await expect(ui.getByRole('tab')).toHaveText(['Page One'])
  await ui.getByRole('button', { name: /^Nueva pestaña/ }).click()
  await expect(ui.getByRole('tab')).toHaveText(['Page One', 'Nueva pestaña'])
  await go(`${site}/two`)
  await expect(ui.getByRole('tab')).toHaveText(['Page One', 'Page Two'])

  await ui.getByRole('tab', { name: 'Page One' }).click()
  await expect.poll(visibleURLs).toEqual([`http://${site}/`])

  await ui.getByRole('button', { name: 'Cerrar Page One' }).click()
  await expect(ui.getByRole('tab')).toHaveText(['Page Two'])
  await ui.getByRole('button', { name: 'Cerrar Page Two' }).click()
  await expect(ui.getByRole('tab')).toHaveText(['Nueva pestaña'])
  await expect.poll(async () => (await views()).length).toBe(1)
})

test('shows an error screen when the server is down', async () => {
  await go('127.0.0.1:1')
  await expect(ui.getByRole('alert')).toContainText('No se ha podido cargar')
  await expect.poll(visibleURLs).toEqual([])
})

test('settings hide the page, and theme plus session survive a restart', async () => {
  await go(site)
  await expect(ui.getByRole('tab')).toHaveText(['Page One'])
  await ui.getByRole('button', { name: 'Ajustes' }).click()
  await expect.poll(visibleURLs).toEqual([])
  // The radio is controlled by main-process state, so it flips after a round trip: click, then wait.
  await ui.getByLabel('Claro').click()
  await expect(ui.getByLabel('Claro')).toBeChecked()
  await expect.poll(() => app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('light')

  await app.close()
  await launch()

  await expect(ui.getByRole('tab')).toHaveText(['Page One'])
  await expect.poll(visibleURLs).toEqual([`http://${site}/`])
  expect(await app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe('light')
})
