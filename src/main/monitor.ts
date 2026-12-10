import type { WebContents } from 'electron'
import type { ConsoleEntry, NetworkEntry } from '../shared/services'

const LIMIT = 500

interface Log {
  console: ConsoleEntry[]
  network: Map<string, NetworkEntry>
}

const logs = new WeakMap<WebContents, Log>()

const LEVELS: Record<string, ConsoleEntry['level']> = { error: 'error', assert: 'error', warning: 'warning', info: 'info', debug: 'debug', verbose: 'debug' }

const where = (url = '', line = 0): string => (url ? `${url}:${line + 1}` : '')

const describe = (arg: any): string =>
  arg.type === 'string' ? arg.value : (arg.description ?? (arg.value === undefined ? arg.type : JSON.stringify(arg.value)))

/** Records console output and network traffic of a page from the moment it is created. */
export function monitor(contents: WebContents): void {
  const log: Log = { console: [], network: new Map() }
  logs.set(contents, log)
  const add = (entry: ConsoleEntry): void => {
    log.console = [...log.console.slice(-LIMIT + 1), entry]
  }
  const patch = (id: string, change: (entry: NetworkEntry) => Partial<NetworkEntry>): void => {
    const entry = log.network.get(id)
    if (entry) log.network.set(id, { ...entry, ...change(entry) })
  }

  const cdp = contents.debugger
  if (!cdp.isAttached()) cdp.attach()
  cdp.on('message', (_e, method, p) => {
    switch (method) {
      case 'Runtime.consoleAPICalled': {
        const frame = p.stackTrace?.callFrames[0]
        const trace = p.type === 'error' || p.type === 'trace' ? stack(p.stackTrace) : ''
        return add({ level: LEVELS[p.type] ?? 'log', text: p.args.map(describe).join(' ') + trace, source: where(frame?.url, frame?.lineNumber), time: p.timestamp })
      }
      case 'Runtime.exceptionThrown': {
        const d = p.exceptionDetails
        return add({ level: 'error', text: d.exception?.description ?? d.text, source: where(d.url ?? d.stackTrace?.callFrames[0]?.url, d.lineNumber), time: p.timestamp })
      }
      case 'Log.entryAdded':
        return add({ level: LEVELS[p.entry.level] ?? 'log', text: p.entry.text, source: where(p.entry.url, p.entry.lineNumber), time: p.entry.timestamp })
      case 'Network.requestWillBeSent': {
        if (log.network.size >= LIMIT) log.network.delete(log.network.keys().next().value!)
        log.network.set(p.requestId, {
          id: p.requestId,
          method: p.request.method,
          url: p.request.url,
          type: p.type ?? '',
          status: 0,
          failed: '',
          start: p.timestamp,
          duration: 0,
          size: 0,
          requestHeaders: p.request.headers,
          responseHeaders: {},
          postData: p.request.postData ?? ''
        })
        return
      }
      case 'Network.responseReceived':
        return patch(p.requestId, () => ({ status: p.response.status, type: p.type, responseHeaders: p.response.headers }))
      case 'Network.loadingFinished':
        return patch(p.requestId, (e) => ({ duration: Math.round((p.timestamp - e.start) * 1000), size: p.encodedDataLength }))
      case 'Network.loadingFailed':
        return patch(p.requestId, (e) => ({ duration: Math.round((p.timestamp - e.start) * 1000), failed: p.errorText }))
    }
  })
  // Not awaited: they resolve once the page has a renderer.
  for (const domain of ['Runtime', 'Log', 'Network']) cdp.sendCommand(`${domain}.enable`).catch(() => {})
}

function stack(trace: any): string {
  return (trace?.callFrames ?? []).map((f: any) => `\n    at ${f.functionName || '(anonymous)'} (${where(f.url, f.lineNumber)})`).join('')
}

export const consoleEntries = (contents?: WebContents): ConsoleEntry[] => (contents && logs.get(contents)?.console) || []
export const networkEntries = (contents?: WebContents): NetworkEntry[] => [...((contents && logs.get(contents)?.network.values()) || [])]

export function clear(contents: WebContents | undefined, kind: 'console' | 'network'): void {
  const log = contents && logs.get(contents)
  if (!log) return
  if (kind === 'console') log.console = []
  else log.network.clear()
}

export async function responseBody(contents: WebContents | undefined, id: string): Promise<string> {
  try {
    const { body, base64Encoded } = await contents!.debugger.sendCommand('Network.getResponseBody', { requestId: id })
    return base64Encoded ? `(binary, ${Math.round((body.length * 3) / 4)} bytes)` : body.slice(0, 100_000)
  } catch {
    return '(body no longer available)'
  }
}
