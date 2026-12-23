import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:https'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')
let server: Server
let dir: string
let port: number
let app: ElectronApplication
let ui: Page

test.beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'devbrowser-tls-'))
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')], { stdio: 'ignore' })
  server = createServer({ key: readFileSync(join(dir, 'key.pem')), cert: readFileSync(join(dir, 'cert.pem')) }, (_q, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>TLS local</title><p>hola</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
  app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: join(dir, 'profile') } })
  await expect.poll(() => app.windows().some(isUI)).toBe(true)
  ui = app.windows().find(isUI)!
})
test.afterAll(async () => {
  await app.close()
  server.close()
  rmSync(dir, { recursive: true, force: true })
})

test('a self-signed https dev server on localhost opens without a certificate error', async () => {
  await ui.getByLabel('Dirección').fill(`https://localhost:${port}/`)
  await ui.getByLabel('Dirección').press('Enter')
  await expect(ui.getByRole('tab')).toHaveText(['TLS local'])
})

test('the device simulator also shows a self-signed https dev server', async () => {
  await ui.getByRole('button', { name: 'Simulador de dispositivos' }).click()
  await ui.getByLabel('Dirección').fill(`https://localhost:${port}/`)
  await ui.getByLabel('Dirección').press('Enter')
  await expect
    .poll(() =>
      app.evaluate(async ({ webContents }) => {
        const guests = webContents.getAllWebContents().filter((c) => c.getType() === 'webview')
        return Promise.all(guests.map((g) => g.executeJavaScript('document.title')))
      })
    )
    .toEqual(['TLS local', 'TLS local'])
})
