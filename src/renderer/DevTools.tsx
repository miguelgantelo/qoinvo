import { useEffect, useRef, useState } from 'react'
import { NO_EMULATION, THROTTLE, USER_AGENTS, VISION, isEmulating, type Emulation, type StorageDump, type ThrottleId } from '../shared/devtools'
import { errorText, services } from '../shared/services'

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
          <pre aria-label="Resultado" className={`break-words whitespace-pre-wrap ${line.failed ? 'text-red-600' : ''}`}>{line.output}</pre>
        </div>
      ))}
      <div ref={end} />
      <div className="flex items-center gap-1 font-mono">
        <span aria-hidden className="text-accent">›</span>
        <input
          aria-label="Ejecutar JavaScript"
          placeholder="Escribe JavaScript y pulsa Intro (document.title, $$('a').length…)"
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
        {lines.length > 0 && <button type="button" className={action} onClick={() => setLines([])}>Borrar</button>}
      </div>
    </div>
  )
}

const when = (seconds: number): string => (seconds ? new Date(seconds * 1000).toLocaleString() : 'Sesión')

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
  if (!dump) return <p className="py-6 text-center text-muted">Leyendo…</p>

  const area = (title: string, name: 'local' | 'session', rows: [string, string][]) => (
    <section aria-label={title} className="grid gap-1">
      <h3 className="font-medium">{title} <span className="text-muted">({rows.length})</span></h3>
      {rows.length === 0 && <p className="text-muted">Vacío.</p>}
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[minmax(6rem,1fr)_2fr_auto] gap-1">
          <code className="truncate self-center" title={k}>{k}</code>
          <input
            aria-label={`Valor de ${k}`}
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
        <button type="button" className={action} onClick={() => void load()}>Actualizar</button>
        <button type="button" className={action} onClick={() => change(() => services.clearSiteData())}>Borrar todos los datos del sitio</button>
        <span className="mx-2 text-muted">Añadir:</span>
        <select aria-label="Dónde guardar" value={kind} onChange={(e) => setKind(e.target.value as 'local' | 'session')} className={field}>
          <option value="local">localStorage</option>
          <option value="session">sessionStorage</option>
        </select>
        <input aria-label="Nueva clave" placeholder="clave" value={key} onChange={(e) => setKey(e.target.value)} className={`${field} w-32`} />
        <input aria-label="Nuevo valor" placeholder="valor" value={value} onChange={(e) => setValue(e.target.value)} className={`${field} w-40`} />
        <button
          type="button"
          className={action}
          disabled={!key}
          onClick={() => change(async () => (await services.setStorage(kind, key, value), setKey(''), setValue('')))}
        >
          Guardar
        </button>
      </div>
      <section aria-label="Cookies" className="grid gap-1">
        <h3 className="font-medium">Cookies <span className="text-muted">({dump.cookies.length})</span></h3>
        {dump.cookies.length === 0 && <p className="text-muted">Esta página no tiene cookies.</p>}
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
      <p className="text-muted">Solo afecta a la pestaña activa y se mantiene al navegar. Recarga para ver cómo responde el sitio.</p>
      <label className="grid gap-1">
        Navegador (User-Agent)
        <div className="flex gap-1">
          <select
            aria-label="Navegador simulado"
            value={preset}
            onChange={(e) => e.target.value !== 'custom' && apply({ userAgent: USER_AGENTS.find((p) => p.id === e.target.value)!.value })}
            className={field}
          >
            {USER_AGENTS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            <option value="custom">Personalizado</option>
          </select>
          <input
            aria-label="User-Agent personalizado"
            placeholder="Mozilla/5.0 …"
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
          Vista
          <select aria-label="Tipo de visión" value={em.vision} onChange={(e) => apply({ vision: e.target.value as Emulation['vision'] })} className={field}>
            {VISION.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="grid gap-1">
          Esquema de color
          <select aria-label="Esquema de color de la pestaña" value={em.colorScheme} onChange={(e) => apply({ colorScheme: e.target.value as Emulation['colorScheme'] })} className={field}>
            <option value="">Como el sistema</option>
            <option value="light">Claro</option>
            <option value="dark">Oscuro</option>
          </select>
        </label>
        <label className="grid gap-1">
          Velocidad de red
          <select aria-label="Velocidad de red de la pestaña" value={em.throttle} onChange={(e) => apply({ throttle: e.target.value as ThrottleId })} className={field}>
            {(Object.keys(THROTTLE) as ThrottleId[]).map((id) => <option key={id} value={id}>{THROTTLE[id].label}</option>)}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {check('Movimiento reducido', 'reducedMotion', 'prefers-reduced-motion: reduce')}
        {check('Estilos de impresión', 'printMedia', 'Muestra la página con @media print')}
        {check('Desactivar JavaScript', 'noScript', 'Las páginas nuevas cargan sin ejecutar scripts')}
        {check('Desactivar caché', 'cacheOff', 'Cada petición va a la red')}
      </div>
      <div className="flex items-center gap-2">
        <button type="button" className={action} disabled={!isEmulating(em)} onClick={() => apply(NO_EMULATION)}>Restablecer todo</button>
        {isEmulating(em) && <span className="text-accent">Hay ajustes activos en esta pestaña.</span>}
        {error && <span className="text-red-600">{error}</span>}
      </div>
    </div>
  )
}
