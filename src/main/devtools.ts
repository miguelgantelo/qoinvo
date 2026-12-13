import type { WebContents } from 'electron'
import { matchMock, NO_EMULATION, parseEmulation, parseMocks, THROTTLE, topFunctions, type CookieRow, type CpuProfile, type Emulation, type HotFunction, type MockRule, type StorageDump } from '../shared/devtools'

const applied = new WeakMap<WebContents, Emulation>()

export const emulationOf = (contents?: WebContents): Emulation => (contents && applied.get(contents)) || NO_EMULATION

/** Applies the tweaks through the debugger, so they affect the tab exactly like DevTools would. */
export async function emulate(contents: WebContents, value: unknown): Promise<Emulation> {
  const em = parseEmulation(value)
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  const send = (method: string, params?: object) => cdp.sendCommand(method, params)
  const net = THROTTLE[em.throttle]
  const features = [
    ...(em.colorScheme ? [{ name: 'prefers-color-scheme', value: em.colorScheme }] : []),
    ...(em.reducedMotion ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [])
  ]
  await Promise.all([
    send('Emulation.setUserAgentOverride', { userAgent: em.userAgent || contents.getUserAgent() }),
    send('Emulation.setEmulatedVisionDeficiency', { type: em.vision }),
    send('Emulation.setEmulatedMedia', { media: em.printMedia ? 'print' : '', features }),
    send('Emulation.setScriptExecutionDisabled', { value: em.noScript }),
    send('Network.setCacheDisabled', { cacheDisabled: em.cacheOff }),
    send('Network.emulateNetworkConditions', { offline: false, latency: net.latency, downloadThroughput: net.down, uploadThroughput: net.up })
  ])
  applied.set(contents, em)
  return em
}

const pageUrl = (contents: WebContents): string => {
  const url = contents.getURL()
  if (!/^https?:/.test(url)) throw new Error('El almacenamiento solo está disponible en páginas http(s)')
  return url
}

const readStorage = (contents: WebContents): Promise<Pick<StorageDump, 'local' | 'session'>> =>
  contents
    .executeJavaScript(`(() => {
      const read = (s) => { try { return Object.keys(s).map((k) => [k, s.getItem(k)]) } catch { return [] } }
      return { local: read(localStorage), session: read(sessionStorage) }
    })()`)
    .catch(() => ({ local: [], session: [] }))

export async function storageOf(contents: WebContents): Promise<StorageDump> {
  const url = pageUrl(contents)
  const cookies: CookieRow[] = (await contents.session.cookies.get({ url })).map((c) => ({
    name: c.name,
    value: c.value,
    domain: c.domain ?? '',
    path: c.path ?? '/',
    secure: !!c.secure,
    httpOnly: !!c.httpOnly,
    expires: Math.round(c.expirationDate ?? 0)
  }))
  return { cookies, ...(await readStorage(contents)) }
}

const area = (kind: string): string => {
  if (kind !== 'local' && kind !== 'session') throw new Error('Tipo de almacenamiento desconocido')
  return kind === 'local' ? 'localStorage' : 'sessionStorage'
}

export async function setStorage(contents: WebContents, kind: string, key: string, value: string): Promise<void> {
  pageUrl(contents)
  await contents.executeJavaScript(`${area(kind)}.setItem(${JSON.stringify(String(key))}, ${JSON.stringify(String(value))})`)
}

export async function removeStorage(contents: WebContents, kind: string, key: string): Promise<void> {
  pageUrl(contents)
  await contents.executeJavaScript(`${area(kind)}.removeItem(${JSON.stringify(String(key))})`)
}

export async function removeCookie(contents: WebContents, name: string, domain: string, path: string): Promise<void> {
  const url = new URL(pageUrl(contents))
  // The cookie's own domain may be a parent of the page's host; remove() needs a URL it matches.
  const host = String(domain).replace(/^\./, '') || url.hostname
  await contents.session.cookies.remove(`${url.protocol}//${host}${path || '/'}`, String(name))
}

export async function clearSiteData(contents: WebContents): Promise<void> {
  const origin = new URL(pageUrl(contents)).origin
  await contents.session.clearStorageData({ origin })
  await contents.session.clearCache()
}

/** Runs one line of JavaScript in the page like the DevTools console does, and says what came back. */
export async function evaluate(contents: WebContents, expression: string): Promise<string> {
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  const reply = await cdp.sendCommand('Runtime.evaluate', {
    expression: String(expression),
    awaitPromise: true,
    replMode: true,
    includeCommandLineAPI: true,
    userGesture: true,
    generatePreview: true
  })
  if (reply.exceptionDetails) return `Error: ${reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text}`
  const result = reply.result
  if (result.type === 'undefined') return 'undefined'
  if (result.objectId && result.subtype !== 'node' && result.type === 'object') {
    try {
      const json = await cdp.sendCommand('Runtime.callFunctionOn', {
        objectId: result.objectId,
        functionDeclaration: 'function () { return JSON.stringify(this, null, 2) }',
        returnByValue: true
      })
      if (typeof json.result?.value === 'string') return json.result.value.slice(0, 20_000)
    } catch {
      // Not serialisable (cycles, host objects): the description below still says what it is.
    }
  }
  if ('value' in result) return typeof result.value === 'string' ? JSON.stringify(result.value) : String(result.value)
  return result.description ?? result.type
}

const mockRules = new WeakMap<WebContents, MockRule[]>()
const mockListening = new WeakSet<WebContents>()

export const mocksOf = (contents?: WebContents): MockRule[] => (contents && mockRules.get(contents)) || []

/** Answers or cancels requests of one tab through the debugger's Fetch domain, like DevTools overrides. */
export async function setMocks(contents: WebContents, value: unknown): Promise<MockRule[]> {
  const rules = parseMocks(value)
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  mockRules.set(contents, rules)
  if (!mockListening.has(contents)) {
    mockListening.add(contents)
    cdp.on('message', (_event, method, params: { requestId: string; request: { url: string } }) => {
      if (method !== 'Fetch.requestPaused') return
      const rule = matchMock(params.request.url, mockRules.get(contents) ?? [])
      const send = (command: string, args: object) => void cdp.sendCommand(command, args).catch(() => {})
      if (!rule) return send('Fetch.continueRequest', { requestId: params.requestId })
      if (rule.action === 'block') return send('Fetch.failRequest', { requestId: params.requestId, errorReason: 'BlockedByClient' })
      send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: rule.status,
        responseHeaders: [
          { name: 'Content-Type', value: rule.contentType },
          { name: 'Access-Control-Allow-Origin', value: '*' }
        ],
        body: Buffer.from(rule.body, 'utf8').toString('base64')
      })
    })
  }
  if (rules.some((r) => r.enabled)) await cdp.sendCommand('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
  else await cdp.sendCommand('Fetch.disable')
  return rules
}

const profiling = new WeakSet<WebContents>()
let lastProfile: CpuProfile | null = null

export const profileState = (contents?: WebContents): boolean => !!contents && profiling.has(contents)

export async function startProfile(contents: WebContents): Promise<void> {
  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  await cdp.sendCommand('Profiler.enable')
  await cdp.sendCommand('Profiler.start')
  profiling.add(contents)
}

export async function stopProfile(contents: WebContents): Promise<HotFunction[]> {
  if (!profiling.has(contents)) throw new Error('No hay un perfil en marcha')
  const { profile } = (await contents.debugger.sendCommand('Profiler.stop')) as { profile: CpuProfile }
  profiling.delete(contents)
  lastProfile = profile
  return topFunctions(profile)
}

/** The last recorded profile, ready to open in Chrome DevTools (Performance → Load profile). */
export const lastProfileJson = (): string => {
  if (!lastProfile) throw new Error('Todavía no hay ningún perfil grabado')
  return JSON.stringify(lastProfile)
}
