import { release } from 'node:os'
import type { WebContents } from 'electron'

const PLATFORM = { linux: 'Linux', win32: 'Windows', darwin: 'macOS' } as const

/** Client hints with the "Google Chrome" brand. Electron only reports "Chromium", which Google sign-in treats as an embedded app. */
export function chromeMetadata(userAgent: string): object {
  const full = /Chrome\/([\d.]+)/.exec(userAgent)?.[1] ?? '0.0.0.0'
  const major = full.split('.')[0]
  return {
    brands: [{ brand: 'Not:A-Brand', version: '8' }, { brand: 'Chromium', version: major }, { brand: 'Google Chrome', version: major }],
    fullVersionList: [{ brand: 'Not:A-Brand', version: '8.0.0.0' }, { brand: 'Chromium', version: full }, { brand: 'Google Chrome', version: full }],
    platform: PLATFORM[process.platform as keyof typeof PLATFORM] ?? 'Linux',
    platformVersion: release(),
    architecture: process.arch === 'arm64' ? 'arm' : 'x86',
    model: '',
    mobile: false,
    bitness: '64',
    wow64: false
  }
}

export async function brandAsChrome(contents: WebContents): Promise<void> {
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  const userAgent = contents.getUserAgent()
  await cdp.sendCommand('Emulation.setUserAgentOverride', { userAgent, userAgentMetadata: chromeMetadata(userAgent) })
}
