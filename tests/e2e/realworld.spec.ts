import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import { createServer as createVite } from 'vite'
import type { State } from '../../src/shared/ipc'

const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')

test('a download completes and is listed', async () => {
  const server = createServer((req, res) => {
    if (req.url === '/file.bin') {
      res.setHeader('content-type', 'application/octet-stream')
      res.setHeader('content-disposition', 'attachment; filename="datos.bin"')
      return res.end(Buffer.alloc(4096, 7))
    }
    res.setHeader('content-type', 'text/html')
    res.end('<title>Descarga</title><a href="/file.bin">bajar</a>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const target = join(dir, 'datos.bin')
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    // Stands in for the save dialog, which cannot be driven headlessly.
    await app.evaluate(({ session }, path) => session.defaultSession.on('will-download', (_e, item) => item.setSavePath(path)), target)
    await ui.getByLabel('Dirección').fill(`${site}/file.bin`)
    await ui.getByLabel('Dirección').press('Enter')
    await expect.poll(async () => ((await ui.evaluate(() => window.browser.getState())) as State).downloads[0]?.state).toBe('completed')
    expect(existsSync(target)).toBe(true)
    expect(readFileSync(target).length).toBe(4096)
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('edits made in the inspector are saved into the source served by a real Vite dev server', async () => {
  const project = mkdtempSync(join(tmpdir(), 'devbrowser-vite-'))
  const userData = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  mkdirSync(join(project, 'src'))
  const css = '.card {\n  width: 200px;\n  color: rgb(0, 128, 0);\n}\n'
  writeFileSync(join(project, 'src', 'style.css'), css)
  writeFileSync(join(project, 'index.html'), '<!doctype html><title>Vite</title><link rel="stylesheet" href="/src/style.css"><div id="box" class="card">hola</div>')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: project })
  git('init', '-b', 'main')
  git('config', 'user.name', 't')
  git('config', 'user.email', 't@example.test')
  git('add', '.')
  git('commit', '-m', 'initial')

  const vite = await createVite({ root: project, configFile: false, logLevel: 'silent', server: { port: 0, host: '127.0.0.1' } })
  await vite.listen()
  const address = vite.httpServer!.address() as AddressInfo
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: userData } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.getByLabel('Dirección').fill(`127.0.0.1:${address.port}`)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Vite' })).toBeVisible()

    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
    }, project)
    await ui.getByRole('button', { name: 'Proyecto', exact: true }).click()
    await ui.getByRole('complementary', { name: 'Proyecto' }).getByRole('button', { name: 'Abrir carpeta…' }).click()
    await expect(ui.getByRole('complementary', { name: 'Proyecto' })).toContainText('Git: main')

    await ui.getByRole('button', { name: 'Inspeccionar elementos' }).click()
    const inspector = ui.getByRole('complementary', { name: 'Inspector de elementos' })
    await inspector.getByRole('tree').getByRole('button', { name: /id="box"/ }).click()
    await inspector.getByRole('button', { name: 'Editar', exact: true }).click()
    await inspector.locator('#css-width').fill('320px')
    await inspector.locator('#css-width').press('Enter')
    await inspector.getByRole('button', { name: 'Guardar en el código…' }).click()
    await inspector.getByRole('button', { name: 'Aplicar al archivo' }).click()
    await expect.poll(() => readFileSync(join(project, 'src', 'style.css'), 'utf8')).toBe(css.replace('200px', '320px'))
  } finally {
    await app.close()
    await vite.close()
    rmSync(project, { recursive: true, force: true })
    rmSync(userData, { recursive: true, force: true })
  }
})
