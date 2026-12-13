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

const PAGE = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Fixture</title><a id="next" href="/two">next</a><input id="name"><div style="height:5000px"></div>`

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')

async function launch(): Promise<void> {
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
}

/** Evaluate an expression inside every device viewport, ordered by width. */
const inDevices = <T>(expression: string): Promise<T[]> =>
  app.evaluate(async ({ webContents }, code) => {
    const guests = webContents.getAllWebContents().filter((c) => c.getType() === 'webview')
    const results = await Promise.all(guests.map((g) => g.executeJavaScript(`Promise.all([innerWidth, (${code})])`)))
    return results.sort((a, b) => a[0] - b[0]).map((r) => r[1])
  }, expression) as Promise<T[]>

/** Real (trusted) input into the narrowest device, as a user would. */
const onPhone = (selector: string, text = '') =>
  app.evaluate(
    async ({ webContents }, { selector, text }) => {
      const guests = webContents.getAllWebContents().filter((c) => c.getType() === 'webview')
      const widths = await Promise.all(guests.map((g) => g.executeJavaScript('innerWidth')))
      const phone = guests[widths.indexOf(Math.min(...widths))]!
      const point = await phone.executeJavaScript(
        `(() => { const el = document.querySelector('${selector}'); el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect();return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`
      )
      for (const type of ['mousePressed', 'mouseReleased']) {
        await phone.debugger.sendCommand('Input.dispatchMouseEvent', { type, button: 'left', clickCount: 1, ...point })
      }
      if (text) await phone.debugger.sendCommand('Input.insertText', { text })
    },
    { selector, text }
  )

async function openFixture(): Promise<void> {
  await ui.getByRole('button', { name: 'Simulador de dispositivos' }).click()
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect.poll(() => inDevices('document.title')).toEqual(['Fixture', 'Fixture'])
  await expect.poll(() => inDevices('[innerWidth, devicePixelRatio]')).toEqual([[390, 3], [768, 2]])
  await ui.getByRole('button', { name: 'Comparar todos' }).click()
}

test('simulates one device at a time with frame, island and zoom', async () => {
  await openFixture()
  const chooser = ui.getByRole('group', { name: 'Elegir dispositivo' })
  await chooser.getByRole('button', { name: 'Móvil', exact: true }).click()
  await expect(ui.getByRole('region', { name: 'Tablet' })).toBeHidden()
  await expect(ui.locator('[data-island]')).toHaveCount(1)
  // The page sits below the island and above the home indicator, like a mobile browser: 844 - 59 - 34, 1024 - 24 - 20.
  await expect.poll(() => inDevices('innerHeight')).toEqual([751, 980])
  await chooser.getByRole('button', { name: 'Tablet', exact: true }).click()
  await expect(ui.getByRole('region', { name: 'Móvil' })).toBeHidden()
  await expect(ui.getByRole('region', { name: 'Tablet' }).locator('[data-kind="tablet"]')).toBeVisible()

  const zoom = ui.getByRole('slider', { name: 'Zoom' })
  const before = Number(await zoom.inputValue())
  const wheel = (deltaY: number) => ui.getByLabel('Lienzo de dispositivos').dispatchEvent('wheel', { deltaY, ctrlKey: true })
  await wheel(-100)
  await expect.poll(async () => Number(await zoom.inputValue())).toBeGreaterThan(before)

  // Ctrl + wheel with the pointer over the device screen itself.
  const zoomed = Number(await zoom.inputValue())
  await app.evaluate(async ({ webContents }) => {
    for (const guest of webContents.getAllWebContents().filter((c) => c.getType() === 'webview')) {
      await guest.debugger.sendCommand('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 100, y: 100, deltaX: 0, deltaY: 120, modifiers: 2 })
    }
  })
  await expect.poll(async () => Number(await zoom.inputValue())).not.toBe(zoomed)
})

test.beforeAll(async () => {
  server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end(PAGE)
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

test('emulates size, pixel ratio, touch, color scheme, motion and offline', async () => {
  await openFixture()
  await expect.poll(() => inDevices('navigator.maxTouchPoints')).toEqual([5, 5])

  await ui.getByLabel('Esquema de color').selectOption('dark')
  await expect.poll(() => inDevices('matchMedia("(prefers-color-scheme: dark)").matches')).toContain(true)
  // Some systems (CI runners on Windows and macOS) already ask for reduced motion: compare with how it started.
  const reducedByDefault = (await inDevices<boolean>('matchMedia("(prefers-reduced-motion: reduce)").matches'))[1]
  await ui.getByLabel('Movimiento reducido').check()
  await expect.poll(() => inDevices('matchMedia("(prefers-reduced-motion: reduce)").matches')).toEqual([true, reducedByDefault])
  await ui.locator('label', { hasText: /^Red/ }).locator('select').selectOption('offline')
  await expect.poll(() => inDevices('fetch("/x").then(() => true, () => false)')).toEqual([false, true])
})

test('adds, resizes, rotates, focuses and removes devices', async () => {
  await openFixture()
  await ui.getByLabel('Añadir dispositivo').selectOption({ label: 'Portátil · 1366×768 @1x' })
  await expect.poll(() => inDevices('innerWidth')).toEqual([390, 768, 1366])

  await ui.getByLabel('Ancho').fill('500')
  await ui.getByLabel('Ancho').press('Enter')
  await expect.poll(() => inDevices('innerWidth')).toEqual([500, 768, 1366])
  await ui.getByRole('button', { name: 'Girar' }).click()
  // Landscape: the island moves to the side, so the page loses 59 px on each: 844 - 118.
  await expect.poll(() => inDevices('innerWidth')).toEqual([726, 768, 1366])

  await ui.getByRole('button', { name: 'Enfocar Tablet' }).click()
  await expect(ui.getByRole('region', { name: 'Portátil' })).toBeHidden()
  await ui.getByRole('button', { name: 'Comparar todos' }).click()
  await ui.getByRole('button', { name: 'Quitar Portátil' }).click()
  await expect.poll(() => inDevices('1')).toHaveLength(2)
})

test('synchronises forms, scroll and navigation, and can be turned off', async () => {
  await openFixture()
  await onPhone('#name', 'hello')
  await expect.poll(() => inDevices('document.querySelector("#name").value')).toEqual(['hello', 'hello'])

  await app.evaluate(async ({ webContents }) => {
    const guest = webContents.getAllWebContents().find((c) => c.getType() === 'webview')!
    await guest.executeJavaScript('scrollTo(0, (document.scrollingElement.scrollHeight - innerHeight) / 2)')
  })
  await expect.poll(() => inDevices('Math.round(scrollY / (document.scrollingElement.scrollHeight - innerHeight) * 10)')).toEqual([5, 5])

  await onPhone('#next')
  await expect.poll(() => inDevices('location.pathname')).toEqual(['/two', '/two'])
  await expect(ui.getByLabel('Dirección')).toHaveValue(`http://${site}/two`)

  await ui.getByLabel('navegación').uncheck()
  await ui.getByLabel('clics y formularios').uncheck()
  await ui.getByRole('button', { name: /^Atrás/ }).click()
  await expect.poll(() => inDevices('location.pathname')).toEqual(['/', '/'])
  await onPhone('#next')
  await expect.poll(() => inDevices('location.pathname')).toEqual(['/two', '/'])
})

test('restores the device workspace after a restart', async () => {
  await openFixture()
  await ui.getByRole('button', { name: 'Quitar Tablet' }).click()
  await expect.poll(() => inDevices('1')).toHaveLength(1)

  await app.close()
  await launch()

  await expect(ui.getByRole('region', { name: 'Móvil' })).toBeVisible()
  await expect(ui.getByRole('region', { name: 'Tablet' })).toHaveCount(0)
  await expect.poll(() => inDevices('innerWidth')).toEqual([390])
})
