import type { WebContents } from 'electron'
import { tr } from '../shared/i18n'

// ponytail: Chromium cannot paint much taller images; longer pages are cut here.
const MAX_HEIGHT = 16000

/** PNG (base64) of what a page shows, or of its whole height. */
export async function capture(contents: WebContents | undefined, fullPage: boolean): Promise<string> {
  if (!contents) throw new Error(tr('Abre una página primero'))
  // ponytail: CDP captures tile the page when a device emulates a pixel ratio, so what is visible
  // comes from capturePage (device shots are therefore 1x). Full page still needs CDP.
  if (!fullPage) return (await contents.capturePage()).toPNG().toString('base64')
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  const { cssContentSize } = await cdp.sendCommand('Page.getLayoutMetrics')
  const { width, height } = cssContentSize
  const { data } = await cdp.sendCommand('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(height, MAX_HEIGHT), scale: 1 }
  })
  return data
}
