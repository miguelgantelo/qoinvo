import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')

test('the interface switches language, switches to Chinese, mirrors for Arabic and remembers the choice', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const launch = () => electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  let app = await launch()
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    let ui = app.windows().find(isUI)!
    await expect(ui.locator('html')).toHaveAttribute('lang', 'es')

    await ui.getByRole('button', { name: 'Ajustes', exact: true }).click()
    await ui.getByLabel('Idioma').selectOption('en')
    await expect(ui.getByRole('button', { name: 'Settings', exact: true })).toBeVisible()
    await expect(ui.locator('html')).toHaveAttribute('dir', 'ltr')

    await ui.getByLabel('Language').selectOption('zh')
    await expect(ui.getByRole('button', { name: '设置', exact: true })).toBeVisible()

    await ui.getByLabel('语言').selectOption('ar')
    await expect(ui.locator('html')).toHaveAttribute('dir', 'rtl')
    await expect(ui.getByRole('button', { name: 'الإعدادات', exact: true })).toBeVisible()

    await app.close()
    app = await launch()
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    ui = app.windows().find(isUI)!
    await expect(ui.locator('html')).toHaveAttribute('dir', 'rtl')
    await ui.getByRole('button', { name: 'الإعدادات', exact: true }).click()
    await ui.getByLabel('اللغة').selectOption('es')
    await expect(ui.getByRole('button', { name: 'Ajustes', exact: true })).toBeVisible()
    await expect(ui.locator('html')).toHaveAttribute('dir', 'ltr')
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
})
