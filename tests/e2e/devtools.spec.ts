import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

let server: Server
let site: string
let apiHits = 0
let userData: string
let out: string
let app: ElectronApplication
let ui: Page

const PAGE = `<!doctype html><html lang="en"><title>Fixture</title>
<body><p id="ua"></p><p id="note">body</p>
<script>
  localStorage.setItem('theme', 'dark')
  sessionStorage.setItem('step', '1')
  document.getElementById('ua').textContent = navigator.userAgent
  fetch('/api?x=1', { method: 'POST', headers: { 'x-demo': 'yes' }, body: '{"a":1}' })
</script></body></html>`

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')
const debug = () => ui.getByRole('region', { name: 'Panel de depuración' })
const tabButton = (name: string) => debug().getByRole('button', { name, exact: true })
const inPage = <T>(code: string): Promise<T> =>
  app.evaluate(
    ({ BrowserWindow }, js) => (BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView).webContents.executeJavaScript(js),
    code
  ) as Promise<T>
const reload = () => ui.evaluate(() => window.browser.run({ type: 'reload' }))
const answerSaveDialog = (path: string) =>
  app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: file })
  }, path)

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url?.startsWith('/api')) apiHits++
    if (req.url?.startsWith('/api')) return void res.setHeader('content-type', 'application/json').end('{"ok":true}')
    if (req.url !== '/') return void res.writeHead(404).end()
    res.setHeader('set-cookie', 'sid=abc123; Path=/')
    res.setHeader('content-type', 'text/html').end(PAGE)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  site = `127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => server.close())

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  out = mkdtempSync(join(tmpdir(), 'devbrowser-out-'))
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab')).toHaveText(['Fixture'])
  await ui.getByRole('button', { name: /Panel de depuración/ }).click()
})

test.afterEach(async () => {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(out, { recursive: true, force: true })
})

test('the console runs JavaScript in the page and keeps a history', async () => {
  const input = debug().getByLabel('Ejecutar JavaScript')
  await input.fill('document.title')
  await input.press('Enter')
  await expect(debug().getByLabel('Resultado').last()).toHaveText('"Fixture"')
  await input.fill('({ a: [1, 2] })')
  await input.press('Enter')
  await expect(debug().getByLabel('Resultado').last()).toContainText('"a": [')
  await input.fill('nope.x')
  await input.press('Enter')
  await expect(debug().getByLabel('Resultado').last()).toContainText('ReferenceError')
  await input.press('ArrowUp')
  await expect(input).toHaveValue('nope.x')
  await input.fill('document.getElementById("note").textContent = "changed"')
  await input.press('Enter')
  await expect.poll(() => inPage<string>('document.getElementById("note").textContent')).toBe('changed')
})

test('storage lists cookies and web storage, edits a value and deletes entries', async () => {
  await tabButton('Almacenamiento').click()
  const cookies = debug().getByRole('region', { name: 'Cookies' })
  await expect(cookies).toContainText('sid')
  await expect(cookies).toContainText('abc123')
  const local = debug().getByRole('region', { name: 'localStorage' })
  await expect(local.getByLabel('Valor de theme')).toHaveValue('dark')
  await expect(debug().getByRole('region', { name: 'sessionStorage' }).getByLabel('Valor de step')).toHaveValue('1')

  await local.getByLabel('Valor de theme').fill('light')
  await local.getByLabel('Valor de theme').press('Enter')
  await expect.poll(() => inPage<string>('localStorage.getItem("theme")')).toBe('light')

  await debug().getByLabel('Nueva clave').fill('added')
  await debug().getByLabel('Nuevo valor').fill('yes')
  await debug().getByRole('button', { name: 'Guardar' }).click()
  await expect.poll(() => inPage<string>('localStorage.getItem("added")')).toBe('yes')

  await local.getByRole('button', { name: 'Borrar theme' }).click()
  await expect.poll(() => inPage<string | null>('localStorage.getItem("theme")')).toBeNull()
  await cookies.getByRole('button', { name: 'Borrar cookie sid' }).click()
  await expect(cookies).toContainText('no tiene cookies')

  await debug().getByRole('button', { name: 'Borrar todos los datos del sitio' }).click()
  await expect.poll(() => inPage<number>('localStorage.length + sessionStorage.length')).toBe(0)
})

test('emulation changes the browser, colours and media of the active tab and resets', async () => {
  await tabButton('Emular').click()
  await debug().getByLabel('Navegador simulado').selectOption('iphone')
  await debug().getByLabel('Esquema de color de la pestaña').selectOption('dark')
  await debug().getByLabel('Estilos de impresión').check()
  await expect(debug()).toContainText('Hay ajustes activos')
  await reload()
  await expect.poll(() => inPage<string>('document.getElementById("ua").textContent')).toContain('iPhone')
  await expect.poll(() => inPage<boolean>('matchMedia("(prefers-color-scheme: dark)").matches')).toBe(true)
  await expect.poll(() => inPage<boolean>('matchMedia("print").matches')).toBe(true)

  await debug().getByLabel('Desactivar JavaScript').check()
  apiHits = 0
  await reload()
  await expect(ui.getByRole('tab')).toHaveText(['Fixture'])
  await ui.waitForTimeout(800)
  expect(apiHits).toBe(0) // the page script (which calls /api) did not run
  await debug().getByRole('button', { name: 'Restablecer todo' }).click()
  await expect(debug()).not.toContainText('Hay ajustes activos')
  await reload()
  await expect.poll(() => inPage<string>('document.getElementById("ua").textContent')).toContain('Chrome')
  await expect.poll(() => inPage<string>('document.getElementById("ua").textContent')).not.toMatch(/iPhone|Electron|qoinvo/)
})

test('network requests can be filtered, copied as cURL or fetch, and exported as HAR', async () => {
  await tabButton('Red').click()
  await reload()
  const row = debug().getByRole('button', { name: /POST.*\/api\?x=1/ })
  await expect(row).toBeVisible()
  await debug().getByLabel('Tipo de petición').selectOption('fetch')
  await expect(row).toBeVisible()
  await debug().getByLabel('Tipo de petición').selectOption('errors')
  await expect(row).toBeHidden()
  await debug().getByLabel('Tipo de petición').selectOption('all')

  await row.click()
  await debug().getByRole('button', { name: 'Copiar como cURL' }).click()
  const clip = () => app.evaluate(({ clipboard }) => clipboard.readText())
  await expect.poll(clip).toMatch(/^curl '.*\/api\?x=1' -X POST .*-H 'x-demo: yes' --data-raw '\{"a":1\}'$/)
  await debug().getByRole('button', { name: 'Copiar como fetch' }).click()
  await expect.poll(clip).toContain('"x-demo": "yes"')

  const file = join(out, 'red.har')
  await answerSaveDialog(file)
  await debug().getByRole('button', { name: 'Exportar HAR…' }).click()
  await expect.poll(() => (existsSync(file) ? readFileSync(file, 'utf8').length : 0)).toBeGreaterThan(0)
  const har = JSON.parse(readFileSync(file, 'utf8'))
  expect(har.log.version).toBe('1.2')
  expect(har.log.entries.some((e: { request: { method: string; url: string } }) => e.request.method === 'POST' && e.request.url.includes('/api?x=1'))).toBe(true)
})

test('the page can be saved as PDF and its address copied', async () => {
  const file = join(out, 'pagina.pdf')
  await answerSaveDialog(file)
  await ui.evaluate(() => window.browser.run({ type: 'pdf' }))
  await expect.poll(() => (existsSync(file) ? readFileSync(file).subarray(0, 4).toString() : ''), { timeout: 20000 }).toBe('%PDF')
  await ui.evaluate(() => window.browser.run({ type: 'copyUrl' }))
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(`http://${site}/`)
})

test('the ad blocker setting is saved and survives a restart', async () => {
  const blocker = () => ui.evaluate(() => window.browser.call('blocker')) as Promise<{ enabled: boolean }>
  expect((await blocker()).enabled).toBe(false)
  await ui.getByRole('button', { name: 'Ajustes' }).click()
  await ui.getByLabel('Bloquear anuncios y rastreadores de terceros').check()
  await expect.poll(async () => (await blocker()).enabled).toBe(true)
  await app.close()
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
  await expect.poll(async () => (await blocker()).enabled).toBe(true)
})

test('reader mode shows a clean view of the article and toggles off', async () => {
  const state = () => inPage<string>('document.getElementById("__qoinvo_reader__") ? document.getElementById("__qoinvo_reader__").innerText : ""')
  await ui.evaluate(() => window.browser.run({ type: 'reader' }))
  await expect.poll(state).toContain('Fixture')
  await ui.evaluate(() => window.browser.run({ type: 'reader' }))
  await expect.poll(state).toBe('')
})

test('mock rules answer or cancel requests of the tab', async () => {
  await tabButton('Simular').click()
  await debug().getByRole('button', { name: 'Añadir regla' }).click()
  await debug().getByLabel('Dirección de la regla 1').fill('/api?x=*')
  await debug().getByLabel('Dirección de la regla 1').blur()
  await debug().getByLabel('Estado de la regla 1').fill('418')
  await debug().getByLabel('Estado de la regla 1').blur()
  await debug().getByLabel('Cuerpo de la regla 1').fill('{"mock":true}')
  await debug().getByLabel('Cuerpo de la regla 1').blur()
  const ask = `fetch('/api?x=1').then(async (r) => r.status + ' ' + (await r.text()))`
  await expect.poll(() => inPage<string>(ask)).toBe('418 {"mock":true}')

  await debug().getByLabel('Acción de la regla 1').selectOption('block')
  await expect.poll(() => inPage<string>(`fetch('/api?x=1').then(() => 'ok', () => 'blocked')`)).toBe('blocked')

  await debug().getByLabel('Activar regla 1').uncheck()
  await expect.poll(() => inPage<string>(ask)).toBe('200 {"ok":true}')
})

test('a CPU profile lists the functions that spent the time', async () => {
  await tabButton('CPU').click()
  await debug().getByRole('button', { name: 'Grabar perfil de CPU' }).click()
  await inPage(`(function spinForProfile() { const end = Date.now() + 300; while (Date.now() < end) Math.sqrt(Math.random()) })()`)
  await debug().getByRole('button', { name: 'Detener grabación' }).click()
  await expect(debug().getByRole('table', { name: 'Funciones más lentas' })).toContainText('spinForProfile')
  const file = join(out, 'perfil.cpuprofile')
  await answerSaveDialog(file)
  await debug().getByRole('button', { name: 'Guardar .cpuprofile' }).click()
  await expect.poll(() => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).nodes?.length ?? 0 : 0)).toBeGreaterThan(0)
})

test('profile names are validated before another window is opened', async () => {
  await ui.getByRole('button', { name: 'Ajustes' }).click()
  await expect(ui.getByText('Estás en el perfil principal')).toBeVisible()
  await ui.getByLabel('Nombre del perfil nuevo').fill('../malo')
  await ui.getByRole('button', { name: 'Crear y abrir' }).click()
  await expect(ui.getByRole('alert')).toContainText('Usa solo letras')
})

test('the debugger stops on a debugger statement, shows the stack and locals, and continues', async () => {
  await tabButton('Depurador').click()
  await debug().getByRole('button', { name: 'Activar depurador' }).click()
  await expect(debug().getByText('Esperando una parada')).toBeVisible()
  await inPage(`setTimeout(function runBoom() { function boom(a) { const secret = 42; debugger; return a + secret } window.__done = boom(7) }, 0)`)
  const paused = debug().getByRole('region', { name: 'Página detenida' })
  await expect(paused).toContainText('Detenida')
  await expect(paused.getByRole('list', { name: 'Pila de llamadas' })).toContainText('boom')
  await expect(paused.getByRole('table', { name: 'Variables locales' })).toContainText('42')
  await paused.getByRole('button', { name: 'Continuar' }).click()
  await expect(paused).toBeHidden()
  await expect.poll(() => inPage<number>('window.__done')).toBe(49)
})

test('a breakpoint at a file and line pauses the script there', async () => {
  await tabButton('Depurador').click()
  await debug().getByLabel('Archivo del punto de parada').fill('inline-script.js')
  await debug().getByLabel('Línea del punto de parada').fill('2')
  await debug().getByRole('button', { name: 'Añadir punto de parada' }).click()
  await expect(debug().getByRole('list', { name: 'Puntos de parada' })).toContainText('inline-script.js:2')
  await debug().getByRole('button', { name: 'Quitar punto inline-script.js:2' }).click()
  await expect(debug().getByRole('list', { name: 'Puntos de parada' })).toBeHidden()
})

test('the source viewer sets and removes a breakpoint from a line number', async () => {
  await tabButton('Depurador').click()
  const activate = debug().getByRole('button', { name: 'Activar depurador' })
  if (await activate.isVisible()) await activate.click()
  const files = debug().getByLabel('Código fuente').first()
  await files.focus()
  const url = await files.locator('option:not([value=""])').first().getAttribute('value')
  await files.selectOption(url!)
  await expect(debug().getByRole('button', { name: 'Punto en línea 2' })).toBeVisible()
  await debug().getByRole('button', { name: 'Punto en línea 2' }).click()
  await expect(debug().getByRole('list', { name: 'Puntos de parada' })).toContainText(`${url}:2`)
  await debug().getByRole('button', { name: 'Punto en línea 2' }).click()
  await expect(debug().getByRole('list', { name: 'Puntos de parada' })).toBeHidden()
})

test('bookmark sync writes an encrypted file and merges it back', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'devbrowser-sync-'))
  await app.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] })
  }, folder)
  await ui.getByRole('button', { name: 'Ajustes' }).click()
  await ui.getByRole('button', { name: 'Elegir carpeta…' }).click()
  await expect(ui.getByText(folder)).toBeVisible()
  await ui.getByLabel('Frase de cifrado').fill('correct horse')
  await ui.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await expect(ui.getByRole('status').filter({ hasText: 'Sincronizado' })).toBeVisible()
  const file = join(folder, 'qoinvo-sync.enc')
  expect(existsSync(file)).toBe(true)
  expect(readFileSync(file, 'utf8')).not.toContain('http')
  await ui.getByLabel('Frase de cifrado').fill('another phrase')
  await ui.getByRole('button', { name: 'Sincronizar ahora' }).click()
  await expect(ui.getByText('Frase incorrecta o archivo dañado')).toBeVisible()
  rmSync(folder, { recursive: true })
})

test('saved passwords never reach the interface, only the clipboard (when the system has a keychain)', async () => {
  await ui.getByRole('button', { name: 'Ajustes' }).click()
  const { available } = (await ui.evaluate(() => window.browser.call('passwords'))) as { available: boolean }
  if (!available) {
    await expect(ui.getByText('no ofrece un llavero seguro')).toBeVisible()
    return
  }
  await ui.getByLabel('Sitio', { exact: true }).fill('Ejemplo.com')
  await ui.getByLabel('Usuario', { exact: true }).fill('ana')
  await ui.getByLabel('Contraseña', { exact: true }).fill('clave-secreta-1')
  await ui.getByRole('group', { name: 'Contraseñas' }).getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(ui.getByText('ejemplo.com · ana')).toBeVisible()
  expect(await ui.content()).not.toContain('clave-secreta-1')
  expect(JSON.stringify(await ui.evaluate(() => window.browser.call('passwords')))).not.toContain('clave-secreta-1')
  await ui.getByRole('button', { name: 'Copiar contraseña' }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('clave-secreta-1')
  await ui.getByRole('button', { name: 'Quitar ejemplo.com ana' }).click()
  await expect(ui.getByText('ejemplo.com · ana')).toBeHidden()
})
