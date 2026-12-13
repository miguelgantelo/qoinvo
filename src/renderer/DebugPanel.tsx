import { useEffect, useState } from 'react'
import { Accessibility, Camera, ChevronDown, ChevronUp, Bug, Cpu, Database, FlaskConical, Gauge, Globe, Paintbrush, Ruler, SlidersHorizontal, Terminal } from 'lucide-react'
import { useResize } from './useResize'
import { CpuProfile, Debugger, EmulationPanel, Mocks, Repl, Storage } from './DevTools'
import { toCurl, toFetch } from '../shared/devtools'
import { errorText, services, type ConsoleEntry, type Issue, type NetworkEntry, type Performance, type WidthReport } from '../shared/services'
import { tr } from '../shared/i18n'

const TABS = {
  console: [Terminal, 'Consola', 'Mensajes y errores de la página, los más nuevos abajo.'],
  network: [Globe, 'Red', 'Todas las peticiones de la página. Pulsa una para ver cabeceras y respuesta.'],
  storage: [Database, 'Almacenamiento', 'Cookies, localStorage y sessionStorage de la página. Edita un valor y pulsa Intro.'],
  debugger: [Bug, 'Depurador', 'Pausa la página en debugger;, errores o un archivo y línea; muestra la pila y las variables.'],
  mocks: [FlaskConical, 'Simular', 'Responde o cancela peticiones de esta pestaña para probar APIs lentas, rotas o ausentes.'],
  cpu: [Cpu, 'CPU', 'Graba un perfil de CPU y muestra las funciones que más tiempo gastan.'],
  emulation: [SlidersHorizontal, 'Emular', 'Cambia el navegador, la red, los colores o la visión de esta pestaña.'],
  responsive: [Ruler, 'Adaptable', 'Busca desbordamientos y elementos que se rompen en otros anchos.'],
  accessibility: [Accessibility, 'Accesibilidad', 'Revisa contraste, etiquetas, texto alternativo y más (axe).'],
  performance: [Gauge, 'Velocidad', 'Cuánto tardó en cargar la página y qué archivos son más lentos.'],
  css: [Paintbrush, 'CSS sin usar', 'Selectores que ahora mismo no coinciden con nada.'],
  screenshots: [Camera, 'Capturas', 'Captura la página y compara antes y después.']
} as const
type Tab = keyof typeof TABS

const action = 'rounded-md border border-line px-3 py-1 hover:bg-line disabled:opacity-40'
const primary = 'justify-self-start rounded-md bg-accent px-3 py-1.5 font-medium text-white hover:opacity-90'
const field = 'h-7 min-w-0 rounded-md border border-line bg-chrome px-2'

type Run = (work: () => Promise<unknown>) => void

/** Results of the checks run so far; kept here so they can be exported together. */
interface Results {
  responsive?: Issue[]
  sweep?: WidthReport[]
  accessibility?: Issue[]
  performance?: Performance
  unused?: string[]
}

export function DebugPanel({ url, onClose }: { url: string; onClose: () => void }) {
  const [height, handle] = useResize('depuración', 320, 160, 700, 'top')
  const [tab, setTab] = useState<Tab>('console')
  const [results, setResults] = useState<Results>({})
  const [shots, setShots] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [tall, setTall] = useState(false)
  const [entries] = usePoll<ConsoleEntry>(() => services.consoleEntries())
  const errors = entries.filter((e) => e.level === 'error').length

  const run: Run = (work) => {
    setStatus(tr('Trabajando…'))
    void work().then(
      () => setStatus(''),
      (reason) => setStatus(errorText(reason))
    )
  }
  const add = (patch: Results) => setResults((old) => ({ ...old, ...patch }))
  const exportReport = () => run(async () => void (await services.saveFile('informe.md', report(url, results, await services.consoleEntries()), false)))

  return (
    <section aria-label={tr("Panel de depuración")} className="relative flex shrink-0 flex-col border-t border-line bg-surface" style={{ height: tall ? '65vh' : height }}>
      {handle}
      <div className="flex flex-wrap items-center gap-1 border-b border-line bg-chrome px-2 py-1.5">
        {(Object.keys(TABS) as Tab[]).map((name) => {
          const [Icon, source] = TABS[name]
          const label = tr(source)
          return (
            <button
              key={name}
              type="button"
              aria-label={label}
              aria-pressed={tab === name}
              onClick={() => setTab(name)}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1 hover:bg-line aria-pressed:bg-surface aria-pressed:text-accent aria-pressed:shadow-sm"
            >
              <Icon size={15} />
              {label}
              {name === 'console' && errors > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs text-white">{errors}</span>}
            </button>
          )
        })}
        <span role="status" className="min-w-0 flex-1 truncate text-muted">{status}</span>
        <button type="button" className={action} onClick={exportReport}>{tr("Exportar informe…")}</button>
        <button type="button" className={action} aria-label={tall ? 'Reducir panel' : 'Ampliar panel'} onClick={() => setTall(!tall)}>
          {tall ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        </button>
        <button type="button" className={action} aria-label={tr("Cerrar panel de depuración")} onClick={onClose}>✕</button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3 select-text">
        <p className="mb-2 text-muted">{tr(TABS[tab][2])}</p>
        {tab === 'console' && <Console />}
        {tab === 'network' && <Network />}
        {tab === 'storage' && <Storage />}
        {tab === 'emulation' && <EmulationPanel />}
        {tab === 'mocks' && <Mocks />}
        {tab === 'debugger' && <Debugger />}
        {tab === 'cpu' && <CpuProfile />}
        {tab === 'responsive' && <Responsive results={results} add={add} run={run} />}
        {tab === 'accessibility' && (
          <div className="grid gap-1">
            <button type="button" className={primary} onClick={() => run(async () => add({ accessibility: await services.accessibilityCheck() }))}>{tr("Pasar auditoría axe")}</button>
            <p className="text-muted">{tr("Las reglas automáticas solo detectan parte de los problemas de accesibilidad.")}</p>
            <Issues list={results.accessibility} />
          </div>
        )}
        {tab === 'performance' && <Timing data={results.performance} measure={() => run(async () => add({ performance: await services.performanceReport() }))} />}
        {tab === 'css' && (
          <div className="grid gap-1">
            <button type="button" className={primary} onClick={() => run(async () => add({ unused: await services.unusedCss() }))}>{tr("Buscar selectores sin usar")}</button>
            <p className="text-muted">{tr("Sin usar en la página tal como está ahora; otros estados o rutas pueden usarlos.")}</p>
            {results.unused?.length === 0 && <p>{tr("Todos los selectores coinciden con algo.")}</p>}
            {results.unused?.map((s, i) => <code key={i}>{s}</code>)}
          </div>
        )}
        {tab === 'screenshots' && <Screenshots shots={shots} setShots={setShots} run={run} />}
      </div>
    </section>
  )
}

function usePoll<T>(read: () => Promise<T[]>): [T[], () => void] {
  const [list, setList] = useState<T[]>([])
  const refresh = () => void read().then(setList)
  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, 600)
    return () => clearInterval(timer)
  }, [])
  return [list, refresh]
}

const LEVEL = { error: 'bg-red-500/10 text-red-600', warning: 'bg-amber-500/10 text-amber-800 dark:text-amber-300', info: '', log: '', debug: 'text-muted' }
const MARK = { error: '⛔', warning: '⚠️', info: 'ℹ️', log: '›', debug: '·' }

function Console() {
  const [entries, refresh] = usePoll<ConsoleEntry>(() => services.consoleEntries())
  const [level, setLevel] = useState('all')
  const [filter, setFilter] = useState('')
  const shown = entries.filter((e) => (level === 'all' || e.level === level) && e.text.toLowerCase().includes(filter.toLowerCase()))
  return (
    <div className="grid gap-1">
      <div className="flex gap-1">
        <select aria-label={tr("Nivel")} value={level} onChange={(e) => setLevel(e.target.value)} className={field}>
          {['all', ...Object.keys(LEVEL)].map((l) => <option key={l} value={l}>{l === 'all' ? 'todos' : l}</option>)}
        </select>
        <input aria-label={tr("Filtrar consola")} placeholder={tr("Filtrar")} value={filter} onChange={(e) => setFilter(e.target.value)} className={field} />
        <button type="button" className={action} onClick={() => void services.clearConsole().then(refresh)}>{tr("Limpiar")}</button>
      </div>
      {shown.length === 0 && <p className="py-6 text-center text-muted">{tr("Aún no hay nada. Recarga la página para capturar sus mensajes.")}</p>}
      {shown.map((e, i) => (
        <div key={i} data-level={e.level} className={`flex gap-2 rounded-md border-b border-line px-2 py-1 font-mono text-xs ${LEVEL[e.level]}`}>
          <span aria-hidden className="w-4 shrink-0 text-center">{MARK[e.level]}</span>
          <span className="min-w-0 flex-1 break-words whitespace-pre-wrap">{e.text}</span>
          <span className="max-w-64 shrink-0 truncate text-muted" title={e.source}>{e.source.split('/').pop()}</span>
        </div>
      ))}
      <Repl />
    </div>
  )
}

const COLUMNS = 'grid grid-cols-[3.5rem_3.5rem_1fr_5rem_4.5rem_4.5rem] gap-2 px-2'

function Network() {
  const [entries, refresh] = usePoll<NetworkEntry>(() => services.networkEntries())
  const [filter, setFilter] = useState('')
  const [kind, setKind] = useState('all')
  const [selected, setSelected] = useState('')
  const [body, setBody] = useState('')
  const [note, setNote] = useState('')
  const entry = entries.find((e) => e.id === selected)
  const pick = (id: string) => {
    setSelected(id)
    setBody('')
    void services.responseBody(id).then(setBody)
  }
  const matches = (e: NetworkEntry) =>
    kind === 'all' ||
    (kind === 'errors' ? !!e.failed || e.status >= 400 : kind === 'fetch' ? ['XHR', 'Fetch'].includes(e.type) : e.type.toLowerCase() === kind)
  const shown = entries.filter((e) => matches(e) && `${e.method} ${e.url} ${e.type} ${e.status}`.toLowerCase().includes(filter.toLowerCase()))
  const copy = (text: string, what: string) => void services.copyText(text).then(() => setNote(tr('{what} copiado', { what })))
  const headers = (h: Record<string, string>) => Object.entries(h).map(([k, v]) => `${k}: ${v}`).join('\n')

  return (
    <div className="flex gap-2">
      <div className="grid min-w-0 flex-1 content-start gap-1">
        <div className="flex gap-1">
          <input aria-label={tr("Filtrar peticiones")} placeholder={tr("Filtrar")} value={filter} onChange={(e) => setFilter(e.target.value)} className={field} />
          <select aria-label={tr("Tipo de petición")} value={kind} onChange={(e) => setKind(e.target.value)} className={field}>
            {[['all', 'todas'], ['errors', 'con error'], ['fetch', 'XHR/fetch'], ['document', 'documentos'], ['script', 'scripts'], ['stylesheet', 'estilos'], ['image', 'imágenes']].map(([id, name]) => <option key={id} value={id}>{tr(name!)}</option>)}
          </select>
          <button type="button" className={action} onClick={() => void services.clearNetwork().then(refresh)}>{tr("Limpiar")}</button>
          <button type="button" className={action} onClick={() => void services.exportHar().then((saved) => saved && setNote(tr('HAR guardado')))}>{tr("Exportar HAR…")}</button>
          <span role="status" className="self-center text-muted">{note}</span>
        </div>
        <div aria-hidden className={`${COLUMNS} font-medium text-muted`}>
          <span>{tr("Método")}</span><span>{tr("Estado")}</span><span>{tr("Dirección")}</span><span>{tr("Tipo")}</span><span>{tr("Tiempo")}</span><span>{tr("Tamaño")}</span>
        </div>
        {shown.length === 0 && <p className="py-6 text-center text-muted">{tr("Sin peticiones todavía. Recarga la página para capturarlas.")}</p>}
        {shown.map((e) => (
          <button key={e.id} type="button" onClick={() => pick(e.id)} className={`${COLUMNS} rounded-md py-0.5 text-left font-mono text-xs hover:bg-line ${selected === e.id ? 'bg-line' : ''} ${e.failed || e.status >= 400 ? 'text-red-600' : ''}`}>
            <span>{e.method}</span>
            <span title={e.failed}>{e.failed ? 'ERR' : e.status || '…'}</span>
            <span className="truncate">{e.url}</span>
            <span className="truncate text-muted">{e.type}</span>
            <span>{e.duration} ms</span>
            <span>{(e.size / 1024).toFixed(1)} kB</span>
          </button>
        ))}
      </div>
      {entry && (
        <div className="flex w-2/5 shrink-0 flex-col gap-1 border-l border-line pl-2">
        <div className="flex gap-1">
          <button type="button" className={action} onClick={() => copy(toCurl(entry), 'cURL')}>{tr("Copiar como cURL")}</button>
          <button type="button" className={action} onClick={() => copy(toFetch(entry), 'fetch')}>{tr("Copiar como fetch")}</button>
          <button type="button" className={action} onClick={() => copy(entry.url, tr('Enlace'))}>{tr("Copiar URL")}</button>
        </div>
        <pre aria-label={tr("Detalles de la petición")} className="overflow-auto font-mono break-all whitespace-pre-wrap">
          {`${entry.method} ${entry.url}\n${entry.failed}\n\n— Cabeceras de la petición\n${headers(entry.requestHeaders)}\n${entry.postData && `\n— Datos enviados\n${entry.postData}\n`}\n— Cabeceras de la respuesta\n${headers(entry.responseHeaders)}\n\n— Cuerpo\n${body}`}
        </pre>
        </div>
      )}
    </div>
  )
}

function Issues({ list }: { list?: Issue[] }) {
  if (!list) return null
  if (!list.length) return <p>{tr("No se han encontrado problemas.")}</p>
  return (
    <ul>
      {list.map((issue, i) => (
        <li key={i} className="flex gap-2 border-b border-line">
          <span className={issue.severity === 'error' ? 'text-red-500' : 'text-amber-700 dark:text-amber-300'}>{issue.kind}</span>
          <code className="max-w-80 truncate" title={issue.selector}>{issue.selector}</code>
          <span>{issue.message}</span>
        </li>
      ))}
    </ul>
  )
}

const DEFAULT_WIDTHS = '320, 375, 414, 768, 1024, 1280, 1440, 1920'

function Responsive({ results, add, run }: { results: Results; add: (r: Results) => void; run: Run }) {
  const [widths, setWidths] = useState(() => localStorage.getItem('breakpoints') ?? DEFAULT_WIDTHS)
  const sweep = () => run(async () => add({ sweep: await services.widthSweep(widths.split(/[\s,]+/).map(Number)) }))
  return (
    <div className="grid gap-2">
      <div className="flex gap-1">
        <button type="button" className={action} onClick={() => run(async () => add({ responsive: await services.responsiveCheck() }))}>{tr("Revisar ancho actual")}</button>
        <input aria-label={tr("Anchos")} value={widths} onChange={(e) => { setWidths(e.target.value); localStorage.setItem('breakpoints', e.target.value) }} className={`${field} flex-1`} />
        <button type="button" className={action} onClick={sweep}>{tr("Recorrer anchos")}</button>
      </div>
      <Issues list={results.responsive} />
      {results.sweep?.map((r) => (
        <details key={r.width}>
          <summary>
            <strong>{r.width}px</strong> — {r.issues.length} problema(s), {r.hidden.length} elemento(s) oculto(s)
          </summary>
          <Issues list={r.issues} />
          {r.hidden.length > 0 && <p className="text-muted">Ocultos: {r.hidden.join(', ')}</p>}
        </details>
      ))}
    </div>
  )
}

function Timing({ data, measure }: { data?: Performance; measure: () => void }) {
  return (
    <div className="grid gap-2">
      <button type="button" className={primary} onClick={measure}>{tr("Medir página")}</button>
      {data && (
        <>
          <dl className="flex flex-wrap gap-2">
            {data.timings.map(([name, ms]) => (
              <div key={name} className="rounded-xl border border-line bg-chrome px-3 py-2">
                <dt className="text-muted">{name}</dt>
                <dd className="text-lg font-semibold">{ms} ms</dd>
              </div>
            ))}
          </dl>
          {data.warnings.map((w) => <p key={w} className="text-amber-700 dark:text-amber-300">{w}</p>)}
          <strong>{tr("Recursos más lentos")}</strong>
          {data.resources.map((r, i) => (
            <div key={i} className="grid grid-cols-[4rem_5rem_1fr] gap-2 font-mono">
              <span>{r.duration} ms</span>
              <span>{(r.size / 1024).toFixed(1)} kB</span>
              <span className="truncate">{r.url}</span>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

function Screenshots({ shots, setShots, run }: { shots: string[]; setShots: (update: (old: string[]) => string[]) => void; run: Run }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-1">
        {[false, true].map((full) => (
          <button key={String(full)} type="button" className={action} onClick={() => run(async () => { const shot = await services.capture(null, full); setShots((old) => [...old, shot].slice(-2)) })}>
            {full ? tr('Capturar página completa') : tr('Capturar lo visible')}
          </button>
        ))}
        <span className="text-muted">{tr("Las dos últimas capturas se ven lado a lado.")}</span>
      </div>
      <div className="flex items-start gap-2">
        {shots.map((shot, i) => (
          <figure key={i} className="min-w-0 flex-1">
            <img alt={`Captura ${i + 1}`} src={`data:image/png;base64,${shot}`} className="max-w-full border border-line" />
            <button type="button" className={action} onClick={() => run(async () => void (await services.saveFile('captura.png', shot, true)))}>{tr("Guardar PNG…")}</button>
          </figure>
        ))}
      </div>
    </div>
  )
}

function report(url: string, results: Results, entries: ConsoleEntry[]): string {
  const issues = (title: string, list?: Issue[]) =>
    list ? `## ${title}\n\n${list.map((i) => `- **${i.kind}** \`${i.selector}\` ${i.message}`).join('\n') || tr('No se han encontrado problemas.')}\n\n` : ''
  const errors = entries.filter((e) => e.level === 'error' || e.level === 'warning')
  return [
    `# ${tr('Informe de la página')}\n\n${url}\n${new Date().toISOString()}\n\n`,
    `## ${tr('Errores y avisos de consola')}\n\n${errors.map((e) => `- ${e.level}: ${e.text} ${e.source}`).join('\n') || tr('Ninguno capturado.')}\n\n`,
    issues(tr('Adaptable'), results.responsive),
    ...(results.sweep ?? []).map((r) => issues(tr('Ancho {n}px', { n: r.width }), r.issues)),
    issues(tr('Accesibilidad (automática)'), results.accessibility),
    results.performance ? `## ${tr('Velocidad')}\n\n${results.performance.timings.map(([k, v]) => `- ${k}: ${v} ms`).join('\n')}\n${results.performance.warnings.map((w) => `- ${w}`).join('\n')}\n\n` : '',
    results.unused ? `## ${tr('Selectores sin usar')}\n\n${results.unused.map((s) => `- \`${s}\``).join('\n') || tr('Ninguno.')}\n` : ''
  ].join('')
}
