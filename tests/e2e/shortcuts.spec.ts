import { test, expect, _electron as electron } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { State } from '../../src/shared/ipc'

// Menu accelerators say CmdOrCtrl: Command on a Mac, Control elsewhere.
const mod = process.platform === 'darwin' ? 'meta' : 'control'
const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')

// macOS handles menu accelerators in the native menu bar, which synthetic input events never reach.
test.skip(process.platform === 'darwin', 'native macOS menu cannot be driven by sendInputEvent')

test('keyboard shortcuts reach the application menu', async () => {
  const server = createServer((_req, res) => {
    res.setHeader('content-type', 'text/html')
    res.end('<title>Atajos</title><p>hola</p>')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const site = `127.0.0.1:${(server.address() as AddressInfo).port}`
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.setViewportSize({ width: 1300, height: 800 })
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    // Sent from the main process as real input to the window, so the menu accelerator table decides.
    const press = (keyCode: string, modifiers: ('control' | 'meta' | 'shift' | 'alt')[]) =>
      app.evaluate(
        ({ BrowserWindow }, [code, mods]) => {
          const contents = BrowserWindow.getAllWindows()[0]!.webContents
          contents.focus()
          for (const type of ['keyDown', 'keyUp'] as const) contents.sendInputEvent({ type, keyCode: code as string, modifiers: mods as never })
        },
        [keyCode, modifiers] as const
      )

    await ui.getByLabel('Dirección').fill(site)
    await ui.getByLabel('Dirección').press('Enter')
    await expect(ui.getByRole('tab', { name: 'Atajos' })).toBeVisible()

    await press('T', [mod])
    await expect.poll(async () => (await state()).tabs.length).toBe(2)
    await press('W', [mod])
    await expect.poll(async () => (await state()).tabs.length).toBe(1)
    await press('N', [mod, 'shift'])
    await expect.poll(async () => (await state()).tabs.some((t) => t.private)).toBe(true)
    await press('W', [mod])
    await expect.poll(async () => (await state()).tabs.some((t) => t.private)).toBe(false)
    await press('U', [mod])
    await expect.poll(async () => (await state()).tabs.some((t) => t.url.startsWith('view-source:'))).toBe(true)
    await press('J', [mod, 'shift'])
    await expect(ui.getByRole('region', { name: 'Panel de depuración' })).toBeVisible()
    await press('L', [mod])
    await expect(ui.getByLabel('Dirección')).toBeFocused()

    // With the web page itself focused the menu must still win.
    const before = (await state()).tabs.length
    await app.evaluate(({ webContents }, modifier) => {
      const page = webContents.getAllWebContents().find((w) => w.getType() === 'window' && w.getURL().startsWith('http'))!
      page.focus()
      for (const type of ['keyDown', 'keyUp'] as const) page.sendInputEvent({ type, keyCode: 'T', modifiers: [modifier as 'control'] })
    }, mod)
    await expect.poll(async () => (await state()).tabs.length).toBe(before + 1)
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('clicking the address bar leaves the whole address selected, ready to copy', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.getByLabel('Dirección').fill('http://localhost:3000/ruta')
    await ui.getByLabel('Dirección').press('Enter')
    await ui.getByRole('button', { name: 'Nueva pestaña (Ctrl+T)' }).click()
    await ui.getByRole('tab').first().click()
    const box = (await ui.getByLabel('Dirección').boundingBox())!
    // A real mouse click: focus selects everything, and the mouse-up must not undo that.
    await ui.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const selected = await ui.evaluate(() => {
      const input = document.activeElement as HTMLInputElement
      return input.selectionEnd! - input.selectionStart! === input.value.length && input.value.length > 0
    })
    expect(selected).toBe(true)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
