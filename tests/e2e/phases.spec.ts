import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { createServer, type Server } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

let server: Server
let site: string
let userData: string
let project: string
let app: ElectronApplication
let ui: Page
let sent: string

const PAGE = `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Fixture</title>
<link rel="stylesheet" href="/site.css">
<body><div id="box" class="card">hello</div><div id="wide">wide</div><img src="/missing.png">
<script>console.warn('fixture warning'); fetch('/data.json'); setTimeout(() => { throw new Error('fixture boom') })</script></body></html>`
const CSS = `/* fixture */
.card {
  width: 200px;
  color: rgb(0, 128, 0);
}
#wide { width: 900px }
.never { color: red }
`

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')
const panel = (name: string) => ui.getByRole('complementary', { name })
const debug = () => ui.getByRole('region', { name: 'Panel de depuración' })
const css = () => readFileSync(join(project, 'site.css'), 'utf8')
const inPage = <T>(code: string): Promise<T> =>
  app.evaluate(
    ({ BrowserWindow }, js) => (BrowserWindow.getAllWindows()[0]!.contentView.children[0] as Electron.WebContentsView).webContents.executeJavaScript(js),
    code
  ) as Promise<T>

test.beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/v1/chat/completions') {
      let body = ''
      req.on('data', (chunk) => (body += chunk))
      req.on('end', () => {
        sent = body
        const content = 'Change it:\n```edit site.css\n<<<<<<< SEARCH\n.never { color: red }\n=======\n.never { color: blue }\n>>>>>>> REPLACE\n```'
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify({ choices: [{ message: { content } }] }))
      })
      return
    }
    if (req.url === '/site.css') return void res.setHeader('content-type', 'text/css').end(css())
    if (req.url === '/data.json') return void res.setHeader('content-type', 'application/json').end('{"answer":42}')
    if (req.url !== '/') return void res.writeHead(404).end()
    res.setHeader('content-type', 'text/html').end(PAGE)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  site = `127.0.0.1:${(server.address() as AddressInfo).port}`
})

test.afterAll(() => server.close())

test.beforeEach(async () => {
  userData = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  project = mkdtempSync(join(tmpdir(), 'devbrowser-project-'))
  writeFileSync(join(project, 'site.css'), CSS)
  writeFileSync(join(project, '.env'), 'SECRET=1')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project })
  git('init', '-b', 'main')
  git('config', 'user.name', 't')
  git('config', 'user.email', 't@example.test')
  git('add', 'site.css')
  git('commit', '-m', 'initial')

  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
  await ui.getByLabel('Dirección').fill(site)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab')).toHaveText(['Fixture'])
})

test.afterEach(async () => {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  rmSync(project, { recursive: true, force: true })
})

async function openProject(): Promise<void> {
  await app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, project)
  await ui.getByRole('button', { name: 'Proyecto', exact: true }).click()
  await panel('Proyecto').getByRole('button', { name: 'Abrir carpeta…' }).click()
  await expect(panel('Proyecto')).toContainText('Git: main')
}

test('edits styles live, undoes, and writes to source only after approval', async () => {
  await openProject()
  await ui.getByRole('button', { name: 'Inspeccionar elementos' }).click()
  const inspector = panel('Inspector de elementos')
  await inspector.getByRole('tree').getByRole('button', { name: /id="box"/ }).click()
  await inspector.getByRole('button', { name: 'Editar', exact: true }).click()

  const width = inspector.locator('#css-width')
  const boxWidth = () => inPage<string>('getComputedStyle(document.getElementById("box")).width')
  await width.fill('320px')
  await width.press('Enter')
  await expect.poll(boxWidth).toBe('320px')
  await inspector.getByRole('button', { name: 'Deshacer' }).click()
  await expect.poll(boxWidth).toBe('200px')
  await inspector.getByRole('button', { name: 'Rehacer' }).click()
  await expect.poll(boxWidth).toBe('320px')

  await inspector.getByRole('button', { name: 'Copiar CSS' }).click()
  await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe('#box {\n  width: 320px;\n}\n')

  await inspector.getByLabel('Regla a actualizar').selectOption({ label: '.card — site.css:2' })
  await inspector.getByRole('button', { name: 'Guardar en el código…' }).click()
  await expect(inspector.getByRole('group', { name: 'Vista previa del cambio' })).toContainText('+  width: 320px;')
  expect(css()).toBe(CSS)
  await inspector.getByRole('button', { name: 'Aplicar al archivo' }).click()
  await expect.poll(css).toBe(CSS.replace('width: 200px', 'width: 320px'))
})

test('project panel runs a command, shows git changes and commits', async () => {
  await openProject()
  const side = panel('Proyecto')
  await side.getByLabel('Comando', { exact: true }).fill('echo from-project && ls')
  await side.getByRole('button', { name: 'Ejecutar' }).click()
  await expect(side.getByLabel('Salida del comando')).toContainText('from-project')
  await expect(side.getByLabel('Salida del comando')).toContainText('exited with code 0')

  writeFileSync(join(project, 'site.css'), `${CSS}/* changed */\n`)
  await side.getByRole('button', { name: 'Actualizar' }).click()
  await side.getByRole('button', { name: 'site.css' }).click()
  await expect(side).toContainText('+/* changed */')
  await side.getByLabel('Incluir site.css').check()
  await side.getByLabel('Mensaje del commit').fill('from the browser')
  await side.getByRole('button', { name: 'Confirmar seleccionados' }).click()
  await expect.poll(() => execFileSync('git', ['log', '--oneline'], { cwd: project }).toString()).toContain('from the browser')

  await expect(ui.evaluate(() => window.browser.call('readFile', '.env'))).rejects.toThrow(/secretos/)
  await expect(ui.evaluate(() => window.browser.call('readFile', '/etc/hostname'))).rejects.toThrow(/fuera del proyecto/)
  await expect(ui.evaluate(() => window.browser.call('readFile', '.git/config'))).rejects.toThrow(/internos de git/)
})

test('debug panel records console and network and runs the diagnostics', async () => {
  await ui.getByRole('button', { name: /Panel de depuración/ }).click()
  await expect(debug().locator('[data-level="warning"]', { hasText: 'fixture warning' })).toContainText('fixture warning')
  await expect(debug()).toContainText('fixture boom')

  await debug().getByRole('button', { name: 'Red', exact: true }).click()
  await debug().getByRole('button', { name: /data\.json/ }).click()
  await expect(debug().getByLabel('Detalles de la petición')).toContainText('"answer":42')

  await debug().getByRole('button', { name: 'Adaptable' }).click()
  await debug().getByLabel('Anchos').fill('375, 1200')
  await debug().getByRole('button', { name: 'Recorrer anchos' }).click()
  await expect(debug().locator('summary').first()).toContainText(/375px — [1-9]/)

  await debug().getByRole('button', { name: 'Accesibilidad' }).click()
  await debug().getByRole('button', { name: 'Pasar auditoría axe' }).click()
  await expect(debug()).toContainText('image-alt')

  await debug().getByRole('button', { name: 'Velocidad' }).click()
  await debug().getByRole('button', { name: 'Medir página' }).click()
  await expect(debug()).toContainText('Tiempo hasta el primer byte')

  await debug().getByRole('button', { name: 'CSS sin usar' }).click()
  await debug().getByRole('button', { name: 'Buscar selectores sin usar' }).click()
  await expect(debug()).toContainText('.never')

  await debug().getByRole('button', { name: 'Capturas' }).click()
  await debug().getByRole('button', { name: 'Capturar lo visible' }).click()
  await expect(debug().getByRole('img', { name: 'Captura 1' })).toBeVisible()

  const file = join(project, 'report.md')
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, file)
  await debug().getByRole('button', { name: 'Exportar informe…' }).click()
  await expect.poll(() => existsSync(file) && readFileSync(file, 'utf8')).toContain('image-alt')
})

test('assistant sends only the reviewed text and applies a change after approval', async () => {
  await openProject()
  await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await ui.getByRole('combobox', { name: 'Proveedor' }).selectOption('openai')
  await ui.getByLabel('Modelo').fill('fake')
  await ui.getByLabel('URL base').fill(`http://${site}/v1`)
  await ui.getByLabel('Revisar y editar el texto exacto antes de cada envío').check()
  await ui.getByRole('button', { name: 'Guardar proveedor' }).click()
  await expect(ui.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible()
  await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await ui.getByRole('button', { name: 'Asistente de IA' }).click()
  const side = panel('Asistente de IA')
  // Only an attached file can be changed by the answer.
  await side.getByText('Archivos (0)').click()
  await side.getByLabel('site.css').check()
  await side.getByText('Archivos (1)').click()
  await side.getByLabel('Pregunta').fill('why red?')
  await side.getByRole('button', { name: 'Enviar', exact: true }).click()
  const payload = await side.getByLabel('Datos a enviar').inputValue()
  expect(payload).toContain('fixture warning')
  expect(payload).toContain('File site.css')
  await side.getByRole('button', { name: `Enviar a ${site}` }).click()
  await side.getByRole('button', { name: 'Ver diferencias' }).click()
  expect(JSON.parse(sent).messages[1].content).toBe(payload)
  expect(css()).toBe(CSS)
  await side.getByRole('button', { name: 'Aprobar y aplicar' }).click()
  await expect.poll(css).toContain('.never { color: blue }')
})

test('with the review turned off the assistant sends straight away, and ignores changes to files it was not given', async () => {
  await openProject()
  await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await ui.getByRole('combobox', { name: 'Proveedor' }).selectOption('openai')
  await ui.getByLabel('Modelo').fill('fake')
  await ui.getByLabel('URL base').fill(`http://${site}/v1`)
  await ui.getByLabel('Revisar y editar el texto exacto antes de cada envío').uncheck()
  await ui.getByRole('button', { name: 'Guardar proveedor' }).click()
  await expect(ui.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible()
  await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
  await ui.getByRole('button', { name: 'Asistente de IA' }).click()
  const side = panel('Asistente de IA')
  await side.getByLabel('Pregunta').fill('why red?')
  await side.getByLabel('Pregunta').press('Enter')
  await expect(side.getByLabel('Datos a enviar')).toHaveCount(0)
  await expect(side.getByLabel('Respuesta')).toBeVisible()
  await expect(side.getByRole('button', { name: 'Ver diferencias' })).toHaveCount(0)
  expect(JSON.parse(sent).messages[1].content).toContain('why red?')
})

test('command palette runs a command', async () => {
  await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items[0]!.submenu!.items.find((i) => i.label === 'Paleta de órdenes')!.click())
  await ui.getByLabel('Orden', { exact: true }).fill('depur')
  await expect(ui.getByRole('option')).toHaveCount(1)
  await ui.getByLabel('Orden', { exact: true }).press('Enter')
  await expect(debug()).toBeVisible()
})
