import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const isUI = (page: { url(): string }) => page.url().endsWith('renderer/index.html')
const AXE = readFileSync(join(process.cwd(), 'node_modules/axe-core/axe.min.js'), 'utf8')

interface Violation {
  id: string
  impact: string
  help: string
  nodes: { target: string[] }[]
}

test('the app interface has no serious accessibility violations in its main views', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'devbrowser-'))
  const app = await electron.launch({ args: ['.'], env: { ...process.env, DEVBROWSER_USER_DATA: dir } })
  try {
    await expect.poll(() => app.windows().some(isUI)).toBe(true)
    const ui = app.windows().find(isUI)!
    await ui.setViewportSize({ width: 1300, height: 800 })
    await ui.evaluate(AXE)
    const scan = async (): Promise<string[]> => {
      const violations = (await ui.evaluate(() =>
        (window as unknown as { axe: { run(): Promise<{ violations: Violation[] }> } }).axe.run().then((r) => r.violations)
      )) as Violation[]
      return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(' ') + ' ' + JSON.stringify((n as any).any?.map((a: any) => a.message))).slice(0, 3).join(' | ')}`)
    }

    const found: Record<string, string[]> = { inicio: await scan() }
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await ui.getByRole('radio', { name: 'Oscuro' }).click()
    found['ajustes oscuro'] = await scan()
    await ui.getByRole('radio', { name: 'Claro' }).click()
    found['ajustes claro'] = await scan()
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    await ui.getByRole('button', { name: 'Panel de depuración (Ctrl+Shift+J)' }).click()
    found['depuración'] = await scan()
    await ui.getByRole('button', { name: 'Panel de depuración (Ctrl+Shift+J)' }).click()
    for (const panel of ['Proyecto', 'Asistente de IA', 'Extensiones']) {
      await ui.getByRole('button', { name: panel, exact: true }).click()
      found[panel] = await scan()
      await ui.getByRole('button', { name: panel, exact: true }).click()
    }
    await ui.getByRole('button', { name: 'Simulador de dispositivos' }).click()
    found['simulador'] = await scan()
    await ui.getByRole('button', { name: 'Simulador de dispositivos' }).click()
    // Every colour preset must keep the interface readable, in both themes.
    await ui.getByRole('button', { name: 'Ajustes' }).click()
    for (const theme of ['Claro', 'Oscuro']) {
      await ui.getByRole('radio', { name: theme }).click()
      const presets = await ui.getByRole('group', { name: 'Colores del navegador' }).getByRole('button').all()
      expect(presets.length).toBeGreaterThanOrEqual(6)
      for (const preset of presets) {
        await preset.click()
        found[`${theme} ${await preset.innerText()}`] = await scan()
      }
    }
    expect(Object.fromEntries(Object.entries(found).filter(([, list]) => list.length))).toEqual({})
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
