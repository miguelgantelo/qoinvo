import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')

test('the debug panel can be resized by dragging its top edge', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.setViewportSize({ width: 1300, height: 800 })

    await ui.getByRole('button', { name: /Panel de depuración/ }).click()
    const panel = ui.getByRole('region', { name: 'Panel de depuración' })
    const before = (await panel.boundingBox())!.height
    const handle = (await ui.getByRole('separator', { name: 'Redimensionar depuración' }).boundingBox())!
    await ui.mouse.move(handle.x + 40, handle.y + 2)
    await ui.mouse.down()
    await ui.mouse.move(handle.x + 40, handle.y - 120, { steps: 5 })
    await ui.mouse.up()
    await expect.poll(async () => (await panel.boundingBox())!.height).toBeGreaterThan(before + 80)

  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
