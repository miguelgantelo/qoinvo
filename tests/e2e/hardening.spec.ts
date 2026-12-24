import { test, expect, _electron as electron, type Page } from '@playwright/test'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { State } from '../../src/shared/ipc'

const isUI = (page: Page): boolean => page.url().endsWith('renderer/index.html')
const FLOOD = '<title>Aluvión</title><script>for(let i=0;i<25;i++)open("/p"+i)</script>'

test('popups need a key press or click and give one tab; private tabs and clearing leave no trace', async () => {
  const server = createServer((_q, res) => res.setHeader('content-type', 'text/html; charset=utf-8').end(FLOOD))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    const state = () => ui.evaluate(() => window.browser.getState()) as Promise<State>
    const run = (type: string) => ui.evaluate((t) => window.browser.run({ type: t } as never), type)
    const visit = async (url: string) => {
      await ui.getByLabel('Dirección').fill(url)
      await ui.getByLabel('Dirección').press('Enter')
      await expect.poll(async () => (await state()).tabs.some((t) => t.title === 'Aluvión' && !t.loading)).toBe(true)
    }
    const zoomIn = () =>
      app.evaluate(({ Menu }) => {
        const all = (items: Electron.MenuItem[]): Electron.MenuItem[] => items.flatMap((i) => [i, ...all(i.submenu?.items ?? [])])
        all(Menu.getApplicationMenu()!.items).find((i) => i.accelerator === 'CmdOrCtrl+Plus')!.click()
      })
    const stored = () =>
      app.evaluate((_e, file) => {
        const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
        const db = new DatabaseSync(file)
        const get = (key: string): string => String((db.prepare('select value from kv where key = ?').get(key) as { value?: string })?.value ?? '')
        const found = { zoom: get('zoom'), history: get('history'), typed: get('typed') }
        db.close()
        return found
      }, join(dir, 'devbrowser.db'))

    const site = `http://127.0.0.1:${port}/`
    await visit(site)
    await ui.waitForTimeout(1000)
    expect((await state()).tabs).toHaveLength(1)

    // One key press, then the page asks for 25 tabs: it gets one.
    await app.evaluate(async ({ webContents }, url) => {
      const page = webContents.getAllWebContents().find((w) => w.getURL() === url)!
      page.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' })
      await new Promise((resolve) => setTimeout(resolve, 200))
      await page.executeJavaScript(`for (let i = 0; i < 25; i++) open('/x' + i); 0`, true)
    }, site)
    await expect.poll(async () => (await state()).tabs.length).toBe(2)
    await ui.waitForTimeout(1000)
    expect((await state()).tabs).toHaveLength(2)

    await run('newPrivate')
    await visit(`http://localhost:${port}/`)
    await zoomIn()
    await ui.waitForTimeout(300)
    expect((await stored()).zoom).not.toContain('localhost')

    expect((await stored()).typed).toContain('127.0.0.1')
    await run('clearData')
    await expect.poll(stored).toEqual({ zoom: '{}', history: '[]', typed: '[]' })
  } finally {
    await app.close()
    server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
