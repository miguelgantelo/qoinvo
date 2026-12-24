import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import pkg from '../package.json'
import extension from '../vscode-extension/package.json'

describe('how the app is shipped', () => {
  it('never switches the sandbox off and locks the Node back doors', () => {
    expect(pkg.build.linux.executableArgs).toEqual([])
    expect(pkg.build.electronFuses).toMatchObject({ runAsNode: false, enableNodeOptionsEnvironmentVariable: false, enableNodeCliInspectArguments: false, onlyLoadAppFromAsar: true })
  })

  it('pins every CI action to a commit', () => {
    const uses = readdirSync('.github/workflows').flatMap((file) => [...readFileSync(`.github/workflows/${file}`, 'utf8').matchAll(/uses: (\S+)/g)].map((m) => m[1]!))
    expect(uses.length).toBeGreaterThan(0)
    expect(uses.filter((u) => !/@[0-9a-f]{40}$/.test(u))).toEqual([])
  })

  it('does not let a workspace choose which program the VS Code extension runs', () => {
    expect(extension.contributes.configuration.properties['qoinvo.path']).toMatchObject({ scope: 'machine' })
  })
})
