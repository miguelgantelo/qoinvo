import { useEffect, useRef, useState } from 'react'
import { NEW_MOCK, NO_DEBUG, NO_EMULATION, THROTTLE, USER_AGENTS, VISION, isEmulating, type DebugState, type DebugStep, type Emulation, type HotFunction, type MockRule, type StorageDump, type ThrottleId } from '../shared/devtools'
import { errorText, services } from '../shared/services'
import { tr } from '../shared/i18n'

const action = 'rounded-md border border-line px-3 py-1 hover:bg-line disabled:opacity-40'
const field = 'h-7 min-w-0 rounded-md border border-line bg-chrome px-2'

interface Line {
  input: string
  output: string
  failed: boolean
}

/** One-line JavaScript console: Enter runs it in the page, arrows walk back through earlier lines. */
export function Repl() {
  const [lines, setLines] = useState<Line[]>([])
  const [text, setText] = useState('')
  const [past, setPast] = useState<string[]>([])
  const [at, setAt] = useState(-1)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'nearest' })
  }, [lines])

  const run = async () => {
    const input = text.trim()
    if (!input) return
    setText('')
    setAt(-1)
    setPast((old) => [input, ...old.filter((l) => l !== input)].slice(0, 50))
    try {
      const output = await services.evaluate(input)
      setLines((old) => [...old, { input, output, failed: output.startsWith('Error:') }])
    } catch (reason) {
      setLines((old) => [...old, { input, output: errorText(reason), failed: true }])
    }
  }

  const walk = (step: number) => {
    const next = Math.min(Math.max(at + step, -1), past.length - 1)
    setAt(next)
    setText(next === -1 ? '' : past[next]!)
  }

  return (
    <div className="grid gap-1 border-t border-line pt-2">
      {lines.map((line, i) => (
        <div key={i} className="font-mono text-xs">
          <div className="text-muted">› {line.input}</div>
          <pre aria-label={tr("Resultado")} className={`break-words whitespace-pre-wrap ${line.failed ? 'text-red-600' : ''}`}>{line.output}</pre>
        </div>
      ))}
      <div ref={end} />
      <div className="flex items-center gap-1 font-mono">
        <span aria-hidden className="text-accent">›</span>
        <input
          aria-label={tr("Ejecutar JavaScript")}
          placeholder={tr("Escribe JavaScript y pulsa Intro (document.title, $$('a').length…)")}
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run()
            if (e.key === 'ArrowUp') (e.preventDefault(), walk(1))
            if (e.key === 'ArrowDown') (e.preventDefault(), walk(-1))
          }}
          className={`${field} flex-1`}
        />
        {lines.length > 0 && <button type="button" className={action} onClick={() => setLines([])}>{tr("Borrar")}</button>}
      </div>
    </div>
  )
}

const when = (seconds: number): string => (seconds ? new Date(seconds * 1000).toLocaleString() : tr('Sesión'))

/** Cookies, localStorage and sessionStorage of the open page: look, edit, delete. */
export function Storage() {
  const [dump, setDump] = useState<StorageDump | null>(null)
  const [error, setError] = useState('')
  const [key, setKey] = useState('')
  const [value, setValue] = useState('')
  const [kind, setKind] = useState<'local' | 'session'>('local')

  const load = () =>
    services.storage().then(
      (data) => (setDump(data), setError('')),
      (reason) => (setDump(null), setError(errorText(reason)))
    )
  useEffect(() => {
    void load()
  }, [])
  const change = (work: () => Promise<unknown>) => void work().then(load, (reason) => setError(errorText(reason)))

  if (error) return <p className="py-6 text-center text-muted">{error}</p>
  if (!dump) return <p className="py-6 text-center text-muted">{tr("Leyendo…")}</p>

  const area = (title: string, name: 'local' | 'session', rows: [string, string][]) => (
    <section aria-label={title} className="grid gap-1">
      <h3 className="font-medium">{title} <span className="text-muted">({rows.length})</span></h3>
      {rows.length === 0 && <p className="text-muted">{tr("Vacío.")}</p>}
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(6rem,1fr)_2fr_auto] gap-1">
          <code className="truncate self-center" title={k}>{k}</code>
          <input
            aria-label={tr('Valor de {key}', { key: k })}
            defaultValue={v}
            spellCheck={false}
            onBlur={(e) => e.target.value !== v && change(() => services.setStorage(name, k, e.target.value))}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={`${field} font-mono`}
          />
          <button type="button" aria-label={`Borrar ${k}`} className={action} onClick={() => change(() => services.removeStorage(name, k))}>✕</button>
        </div>
      ))}
    </section>
  )

  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-center gap-1">
        <button type="button" className={action} onClick={() => void load()}>{tr("Actualizar")}</button>
        <button type="button" className={action} onClick={() => change(() => services.clearSiteData())}>{tr("Borrar todos los datos del sitio")}</button>
        <span className="mx-2 text-muted">{tr("Añadir:")}</span>
        <select aria-label={tr("Dónde guardar")} value={kind} onChange={(e) => setKind(e.target.value as 'local' | 'session')} className={field}>
          <option value="local">{tr("localStorage")}</option>
          <option value="session">{tr("sessionStorage")}</option>
        </select>
        <input aria-label={tr("Nueva clave")} placeholder={tr("clave")} value={key} onChange={(e) => setKey(e.target.value)} className={`${field} w-32`} />
        <input aria-label={tr("Nuevo valor")} placeholder={tr("valor")} value={value} onChange={(e) => setValue(e.target.value)} className={`${field} w-40`} />
        <button
          type="button"
          className={action}
          disabled={!key}
          onClick={() => change(async () => (await services.setStorage(kind, key, value), setKey(''), setValue('')))}
        >
          {tr("Guardar")}
        </button>
      </div>
      <section aria-label={tr("Cookies")} className="grid gap-1">
        <h3 className="font-medium">{tr("Cookies")} <span className="text-muted">({dump.cookies.length})</span></h3>
        {dump.cookies.length === 0 && <p className="text-muted">{tr("Esta página no tiene cookies.")}</p>}
        {dump.cookies.map((c) => (
          <div key={`${c.name}|${c.domain}|${c.path}`} className="grid grid-cols-[minmax(6rem,1fr)_2fr_8rem_auto] items-center gap-2 font-mono text-xs">
            <code className="truncate" title={`${c.name} · ${c.domain}${c.path}`}>{c.name}</code>
            <span className="truncate" title={c.value}>{c.value}</span>
            <span className="text-muted">{[c.secure && 'Secure', c.httpOnly && 'HttpOnly', when(c.expires)].filter(Boolean).join(' · ')}</span>
            <button type="button" aria-label={`Borrar cookie ${c.name}`} className={action} onClick={() => change(() => services.removeCookie(c.name, c.domain, c.path))}>✕</button>
          </div>
        ))}
      </section>
      {area('localStorage', 'local', dump.local)}
      {area('sessionStorage', 'session', dump.session)}
    </div>
  )
}

/** Makes the active tab behave like another browser, network or user without leaving the app. */
export function EmulationPanel() {
  const [em, setEm] = useState<Emulation>(NO_EMULATION)
  const [error, setError] = useState('')
  useEffect(() => {
    void services.emulation().then(setEm, () => {})
  }, [])

  const apply = (patch: Partial<Emulation>) => {
    const next = { ...em, ...patch }
    setEm(next)
    services.setEmulation(next).then(
      (saved) => (setEm(saved), setError('')),
      (reason) => setError(errorText(reason))
    )
  }
  const preset = USER_AGENTS.find((p) => p.value === em.userAgent)?.id ?? 'custom'
  const check = (label: string, name: 'reducedMotion' | 'printMedia' | 'noScript' | 'cacheOff', hint: string) => (
    <label className="flex items-center gap-2" title={hint}>
      <input type="checkbox" checked={em[name]} onChange={(e) => apply({ [name]: e.target.checked })} />
      {label}
    </label>
  )

  return (
    <div className="grid max-w-3xl gap-3">
      <p className="text-muted">{tr("Solo afecta a la pestaña activa y se mantiene al navegar. Recarga para ver cómo responde el sitio.")}</p>
      <label className="grid gap-1">
        {tr("Navegador (User-Agent)")}
        <div className="flex gap-1">
          <select
            aria-label={tr("Navegador simulado")}
            value={preset}
            onChange={(e) => e.target.value !== 'custom' && apply({ userAgent: USER_AGENTS.find((p) => p.id === e.target.value)!.value })}
            className={field}
          >
            {USER_AGENTS.map((p) => <option key={p.id} value={p.id}>{tr(p.name)}</option>)}
            <option value="custom">{tr("Personalizado")}</option>
          </select>
          <input
            aria-label={tr("User-Agent personalizado")}
            placeholder={tr("Mozilla/5.0 …")}
            value={em.userAgent}
            spellCheck={false}
            onChange={(e) => setEm({ ...em, userAgent: e.target.value })}
            onBlur={() => apply({})}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={`${field} flex-1 font-mono text-xs`}
          />
        </div>
      </label>
      <div className="flex flex-wrap gap-4">
        <label className="grid gap-1">
          {tr("Vista")}
          <select aria-label={tr("Tipo de visión")} value={em.vision} onChange={(e) => apply({ vision: e.target.value as Emulation['vision'] })} className={field}>
            {VISION.map(([id, name]) => <option key={id} value={id}>{tr(name)}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          {tr("Esquema de color")}
          <select aria-label={tr("Esquema de color de la pestaña")} value={em.colorScheme} onChange={(e) => apply({ colorScheme: e.target.value as Emulation['colorScheme'] })} className={field}>
            <option value="">{tr("Como el sistema")}</option>
            <option value="light">{tr("Claro")}</option>
            <option value="dark">{tr("Oscuro")}</option>
          </select>
        </label>
        <label className="grid gap-1">
          {tr("Velocidad de red")}
          <select aria-label={tr("Velocidad de red de la pestaña")} value={em.throttle} onChange={(e) => apply({ throttle: e.target.value as ThrottleId })} className={field}>
            {(Object.keys(THROTTLE) as ThrottleId[]).map((id) => <option key={id} value={id}>{tr(THROTTLE[id].label)}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {check(tr('Movimiento reducido'), 'reducedMotion', 'prefers-reduced-motion: reduce')}
        {check(tr('Estilos de impresión'), 'printMedia', tr('Muestra la página con @media print'))}
        {check(tr('Desactivar JavaScript'), 'noScript', tr('Las páginas nuevas cargan sin ejecutar scripts'))}
        {check(tr('Desactivar caché'), 'cacheOff', tr('Cada petición va a la red'))}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={action} disabled={!isEmulating(em)} onClick={() => apply(NO_EMULATION)}>{tr("Restablecer todo")}</button>
        {isEmulating(em) && <span className="text-accent">{tr("Hay ajustes activos en esta pestaña.")}</span>}
        {error && <span className="text-red-600">{error}</span>}
      </div>
    </div>
  )
}

/** Rules that answer or cancel requests of the active tab, to try a page against slow, broken or missing APIs. */
export function Mocks() {
  const [rules, setRules] = useState<MockRule[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    void services.mocks().then(setRules, () => {})
  }, [])

  const save = (next: MockRule[]) => {
    setRules(next)
    // The list on screen is the user's draft; rules without an address are simply not applied yet.
    services.setMocks(next).then(() => setError(''), (reason) => setError(errorText(reason)))
  }
  const edit = (i: number, patch: Partial<MockRule>) => save(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  return (
    <div className="grid gap-2">
      <p className="text-muted">
        {tr('Responde a las peticiones de esta pestaña con un valor fijo, o las cancela. El texto admite * como comodín. Recarga para verlo en acción.')}
      </p>
      {rules.map((rule, i) => (
        <div key={i} className="grid gap-1 rounded-md border border-line p-2">
          <div className="flex flex-wrap items-center gap-1">
            <input type="checkbox" aria-label={tr('Activar regla {n}', { n: i + 1 })} checked={rule.enabled} onChange={(e) => edit(i, { enabled: e.target.checked })} />
            <input
              aria-label={tr('Dirección de la regla {n}', { n: i + 1 })}
              placeholder={tr("/api/*/usuarios")}
              defaultValue={rule.pattern}
              onBlur={(e) => e.target.value !== rule.pattern && edit(i, { pattern: e.target.value })}
              className={`${field} min-w-48 flex-1 font-mono`}
            />
            <select aria-label={`Acción de la regla ${i + 1}`} value={rule.action} onChange={(e) => edit(i, { action: e.target.value as MockRule['action'] })} className={field}>
              <option value="mock">{tr("Responder con…")}</option>
              <option value="block">{tr("Cancelar")}</option>
            </select>
            <button type="button" aria-label={`Quitar regla ${i + 1}`} className={action} onClick={() => save(rules.filter((_, j) => j !== i))}>✕</button>
          </div>
          {rule.action === 'mock' && (
            <div className="flex flex-wrap gap-1">
              <input aria-label={`Estado de la regla ${i + 1}`} type="number" defaultValue={rule.status} onBlur={(e) => edit(i, { status: Number(e.target.value) })} className={`${field} w-20`} />
              <input aria-label={`Tipo de la regla ${i + 1}`} defaultValue={rule.contentType} onBlur={(e) => edit(i, { contentType: e.target.value })} className={`${field} w-48 font-mono`} />
              <textarea
                aria-label={tr('Cuerpo de la regla {n}', { n: i + 1 })}
                defaultValue={rule.body}
                spellCheck={false}
                rows={2}
                onBlur={(e) => e.target.value !== rule.body && edit(i, { body: e.target.value })}
                className="min-w-48 flex-1 rounded-md border border-line bg-chrome px-2 py-1 font-mono text-xs"
              />
            </div>
          )}
        </div>
      ))}
      <div className="flex items-center gap-2">
        <button type="button" className={action} onClick={() => save([...rules, { ...NEW_MOCK }])}>{tr("Añadir regla")}</button>
        {error && <span className="text-red-600">{error}</span>}
      </div>
    </div>
  )
}

/** CPU profile of the active tab: record while you use the page, see the slowest functions, save for DevTools. */
export function CpuProfile() {
  const [running, setRunning] = useState(false)
  const [top, setTop] = useState<HotFunction[] | null>(null)
  const [note, setNote] = useState('')
  useEffect(() => {
    void services.profiling().then(setRunning, () => {})
  }, [])
  const fail = (reason: unknown) => setNote(errorText(reason))

  return (
    <div className="grid gap-2">
      <p className="text-muted">{tr("Graba, usa la página y detén: verás qué funciones gastan más tiempo propio.")}</p>
      <div className="flex items-center gap-2">
        {running ? (
          <button type="button" className={action} onClick={() => void services.stopProfile().then((rows) => (setTop(rows), setRunning(false), setNote('')), fail)}>
            {tr("Detener grabación")}
          </button>
        ) : (
          <button type="button" className={action} onClick={() => void services.startProfile().then(() => (setRunning(true), setNote('')), fail)}>
            {tr("Grabar perfil de CPU")}
          </button>
        )}
        {top && (
          <button type="button" className={action} onClick={() => void services.saveProfile().then((saved) => saved && setNote(tr('Perfil guardado')), fail)}>
            {tr("Guardar .cpuprofile")}
          </button>
        )}
        {running && <span className="text-accent">{tr("Grabando…")}</span>}
        <span role="status" className="text-muted">{note}</span>
      </div>
      {top && top.length === 0 && <p className="text-muted">{tr("No se registró ninguna función con tiempo propio.")}</p>}
      {top && top.length > 0 && (
        <table aria-label={tr("Funciones más lentas")} className="w-full text-left font-mono text-xs">
          <thead className="text-muted"><tr><th className="pr-4">{tr("ms")}</th><th className="pr-4">{tr("Función")}</th><th>{tr("Dónde")}</th></tr></thead>
          <tbody>
            {top.map((row) => (
              <tr key={`${row.name}|${row.where}`}>
                <td className="pr-4">{row.ms.toFixed(1)}</td>
                <td className="pr-4">{row.name}</td>
                <td className="break-all">{row.where}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

const STEP_LABELS: [DebugStep, string][] = [
  ['resume', 'Continuar'],
  ['over', 'Paso a paso'],
  ['into', 'Entrar'],
  ['out', 'Salir']
]

const MAX_LINES = 3000

/** Source of a loaded script; a click on a line number sets or removes a breakpoint there. */
function Source({ state, run }: { state: DebugState; run: (work: Promise<DebugState>) => void }) {
  const [files, setFiles] = useState<string[]>([])
  const [file, setFile] = useState('')
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const refresh = () => void services.debugScripts().then(setFiles, () => {})

  useEffect(() => {
    if (state.enabled) refresh()
  }, [state.enabled])

  const open = (url: string) => {
    setFile(url)
    setText('')
    setError('')
    if (url) void services.scriptSource(url).then(setText, (reason) => setError(errorText(reason)))
  }
  const toggle = (line: number) => {
    const set = state.breakpoints.find((b) => b.url === file && b.line === line)
    run(set ? services.removeBreakpoint(set.id) : services.addBreakpoint(file, line))
  }
  const lines = text.split('\n')

  return (
    <div className="grid gap-1">
      <select aria-label={tr("Código fuente")} value={file} onFocus={refresh} onChange={(e) => open(e.target.value)} className={`${field} font-mono`}>
        <option value="">{tr("Elige un archivo")}</option>
        {files.map((f) => <option key={f} value={f}>{f}</option>)}
      </select>
      {error && <p role="alert" className="text-red-600">{error}</p>}
      {text && (
        <>
          <p className="text-muted">{tr("Pulsa un número de línea para poner o quitar un punto de parada.")}</p>
          <pre aria-label={tr("Código fuente")} className="max-h-64 overflow-auto rounded-md border border-line font-mono text-xs">
            {lines.slice(0, MAX_LINES).map((code, i) => {
              const on = state.breakpoints.some((b) => b.url === file && b.line === i + 1)
              return (
                <div key={i} className="flex">
                  <button type="button" aria-label={`Punto en línea ${i + 1}`} aria-pressed={on} onClick={() => toggle(i + 1)} className={`w-12 shrink-0 pr-2 text-right ${on ? 'bg-accent text-white' : 'text-muted hover:bg-line'}`}>{i + 1}</button>
                  <code className="whitespace-pre pl-2">{code}</code>
                </div>
              )
            })}
          </pre>
        </>
      )}
    </div>
  )
}

/** Pause the page on `debugger;`, on errors or at a file and line, look at the call stack and local variables, and step. */
export function Debugger() {
  const [state, setState] = useState<DebugState>(NO_DEBUG)
  const [url, setUrl] = useState('')
  const [line, setLine] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    const read = () => void services.debuggerState().then(setState, () => {})
    read()
    const timer = setInterval(read, 600)
    return () => clearInterval(timer)
  }, [])
  const run = (work: Promise<DebugState>) => void work.then((next) => (setState(next), setError('')), (reason) => setError(errorText(reason)))

  return (
    <div className="grid gap-3">
      <p className="text-muted">
        {tr('Se detiene en las instrucciones debugger;, en errores y en los puntos que añadas. Mientras está detenida, la página no responde: pulsa Continuar.')}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          {tr("Parar en errores")}
          <select
            aria-label={tr("Parar en errores")}
            value={state.exceptions}
            onChange={(e) => run(services.setDebugger(e.target.value as DebugState['exceptions']))}
            className={field}
          >
            <option value="none">{tr("Nunca")}</option>
            <option value="uncaught">{tr("Solo los no capturados")}</option>
            <option value="all">{tr("Todos")}</option>
          </select>
        </label>
        {!state.enabled && <button type="button" className={action} onClick={() => run(services.setDebugger('none'))}>{tr("Activar depurador")}</button>}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <input aria-label={tr("Archivo del punto de parada")} placeholder={tr("app.js")} value={url} onChange={(e) => setUrl(e.target.value)} className={`${field} w-48 font-mono`} />
        <input aria-label={tr("Línea del punto de parada")} placeholder={tr("línea")} inputMode="numeric" value={line} onChange={(e) => setLine(e.target.value)} className={`${field} w-20`} />
        <button
          type="button"
          className={action}
          disabled={!url || !line}
          onClick={() => run(services.addBreakpoint(url, Number(line)).then((next) => (setUrl(''), setLine(''), next)))}
        >
          {tr("Añadir punto de parada")}
        </button>
      </div>
      {state.enabled && <Source state={state} run={run} />}
      {state.breakpoints.length > 0 && (
        <ul aria-label={tr("Puntos de parada")} className="grid gap-1 font-mono text-xs">
          {state.breakpoints.map((b) => (
            <li key={b.id} className="flex items-center gap-2">
              <span>{b.url}:{b.line}</span>
              <button type="button" aria-label={`Quitar punto ${b.url}:${b.line}`} className={action} onClick={() => run(services.removeBreakpoint(b.id))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      {state.paused ? (
        <section aria-label={tr("Página detenida")} className="grid gap-2 rounded-md border border-accent p-2">
          <div className="flex flex-wrap items-center gap-1">
            <strong>Detenida ({state.paused.reason})</strong>
            {STEP_LABELS.map(([step, label]) => (
              <button key={step} type="button" className={action} onClick={() => run(services.stepDebugger(step))}>{tr(label)}</button>
            ))}
          </div>
          <ol aria-label={tr("Pila de llamadas")} className="grid gap-0.5 font-mono text-xs">
            {state.paused.frames.map((f, i) => (
              <li key={i}><span className="font-medium">{f.name}</span> <span className="text-muted">{f.where}</span></li>
            ))}
          </ol>
          <table aria-label={tr("Variables locales")} className="text-left font-mono text-xs">
            <tbody>
              {state.paused.locals.map(([name, value]) => (
                <tr key={name}><td className="pr-4 font-medium">{name}</td><td className="break-all">{value}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        state.enabled && <p className="text-muted">{tr("En marcha. Esperando una parada…")}</p>
      )}
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </div>
  )
}
