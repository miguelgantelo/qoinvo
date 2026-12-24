import { test, expect, _electron as electron, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')

type Reply = { status: number; body: string }
const cases: [string, Reply | 'closed', RegExp][] = [
  ['an unauthorised key', { status: 401, body: '{}' }, /401/],
  ['a server error', { status: 500, body: 'boom' }, /500/],
  ['an answer without text', { status: 200, body: '{"choices":[]}' }, /no devolvió texto/],
  ['a server that is not there', 'closed', /fetch failed|ECONNREFUSED|Failed to fetch|error/i]
]

for (const [name, reply, message] of cases) {
  test(`the chat shows ${name} as an error and stays usable`, async () => {
    const server = createServer((_q, res) => {
      const r = reply === 'closed' ? { status: 200, body: '{}' } : reply
      res.writeHead(r.status, { 'content-type': 'application/json' }).end(r.body)
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`
    if (reply === 'closed') await new Promise((resolve) => server.close(resolve))
    const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
    const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
    try {
      await expect.poll(() => app.windows().some(isUI)).toBe(true)
      const ui = app.windows().find(isUI)!
      await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
      await ui.getByRole('combobox', { name: 'Proveedor' }).selectOption('openai')
      await ui.getByLabel('Modelo').fill('fake')
      await ui.getByLabel('URL base').fill(base)
      await ui.getByRole('button', { name: 'Guardar proveedor' }).click()
      await expect(ui.getByRole('status').filter({ hasText: 'Guardado' })).toBeVisible()
      await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
      await ui.getByRole('button', { name: 'Asistente de IA' }).click()
      const chat = ui.getByRole('complementary', { name: 'Asistente de IA' })
      await chat.getByLabel('Pregunta').fill('hola')
      await chat.getByLabel('Pregunta').press('Enter')
      // Nothing leaves before the user has seen it.
      await chat.getByRole('button', { name: /^Enviar a / }).click()
      await expect(chat.getByRole('alert')).toContainText(message, { timeout: 15000 })
      await expect(chat.getByRole('status')).toHaveCount(0)
      await expect(chat.getByLabel('Pregunta')).toBeEnabled()
    } finally {
      await app.close()
      if (reply !== 'closed') server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
}

test('saving a provider with an insecure remote address is refused with a clear message', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await ui.getByRole('combobox', { name: 'Proveedor' }).selectOption('openai')
    await ui.getByLabel('Modelo').fill('x')
    await ui.getByLabel('URL base').fill('http://example.com/v1')
    await ui.getByRole('button', { name: 'Guardar proveedor' }).click()
    await expect(ui.getByRole('alert').filter({ hasText: 'https' })).toBeVisible()
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
