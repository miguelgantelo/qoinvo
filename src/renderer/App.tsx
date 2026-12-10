import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Bot, Bug, Code, FolderCode, House, MonitorSmartphone, Plus, Puzzle, RotateCw, Search, Settings, SquareDashedMousePointer, Star, X } from 'lucide-react'
import { ExtensionsPanel } from './ExtensionsPanel'
import type { Api, State, Tab, Theme } from '../shared/ipc'
import { services, type Project } from '../shared/services'
import { AIPanel, type Selection } from './AIPanel'
import { DownloadBar, FindBar } from './BrowserBars'
import { CommandPalette, type PaletteCommand } from './CommandPalette'
import { DebugPanel } from './DebugPanel'
import { ProjectPanel } from './ProjectPanel'
import { activeDevice, DeviceWorkspace, useWorkspace } from './Devices'
import { ElementInspector } from './ElementInspector'
import logo from '../../build/icon.svg'
import { ENGINES, validTemplate } from '../shared/url'

declare global {
  interface Window {
    browser: Api
  }
}

const browser = window.browser

function useBrowserState(): State | null {
  const [state, setState] = useState<State | null>(null)
  useEffect(() => {
    const unsubscribe = browser.onState(setState)
    void browser.getState().then(setState)
    return unsubscribe
  }, [])
  return state
}

export function App() {
  const state = useBrowserState()
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [workspace, change] = useWorkspace()
  const [side, setSide] = useState<'inspect' | 'project' | 'ai' | 'extensions' | null>(null)
  const [debugging, setDebugging] = useState(false)
  const [finding, setFinding] = useState(false)
  const [palette, setPalette] = useState(false)
  const [project, setProject] = useState<Project | null>(null)
  const [selection, setSelection] = useState<Selection | null>(null)
  const inspecting = side === 'inspect'
  const toggle = (name: NonNullable<typeof side>) => setSide((open) => (open === name ? null : name))
  useEffect(
    () =>
      browser.onMenu((action) => {
        if (action === 'palette') setPalette((open) => !open)
        else if (action === 'debug') setDebugging((open) => !open)
        else if (action === 'inspect') toggle('inspect')
        else if (action === 'find') {
          setFinding(true)
          document.querySelector<HTMLInputElement>('[role=search] input')?.focus()
        }
      }),
    []
  )
  const [deviceId, setDeviceId] = useState<string | null>(null)
  const tab = state?.tabs.find((t) => t.id === state.activeId)
  if (!state || !tab || !workspace) return null
  const devices = workspace.mode === 'devices'
  const toggleDevices = () => {
    setSettingsOpen(false)
    change((w) => ({ ...w, mode: devices ? 'browser' : 'devices' }))
  }

  const target = devices ? (activeDevice(workspace, deviceId)?.id ?? null) : null

  const commands: PaletteCommand[] = [
    { label: 'Nueva pestaña', run: () => browser.run({ type: 'new' }) },
    { label: 'Cerrar pestaña', run: () => browser.run({ type: 'close', id: tab.id }) },
    { label: 'Recargar', run: () => browser.run({ type: 'reload' }) },
    { label: 'Ir al inicio', run: () => browser.run({ type: 'home' }) },
    { label: 'Buscar en la página', run: () => setFinding(true) },
    { label: 'Inspector de elementos', run: () => toggle('inspect') },
    { label: 'Simulador de dispositivos', run: toggleDevices },
    { label: 'Panel de depuración', run: () => setDebugging((open) => !open) },
    { label: 'Panel de proyecto', run: () => toggle('project') },
    { label: 'Asistente de IA', run: () => toggle('ai') },
    { label: 'Extensiones', run: () => toggle('extensions') },
    { label: 'Añadir esta página a marcadores', run: () => browser.run({ type: 'bookmark' }) },
    { label: 'Abrir ajustes', run: () => setSettingsOpen(true) },
    { label: 'DevTools de la página', run: () => browser.run({ type: 'devtools' }) },
    ...(['system', 'light', 'dark'] as const).map((theme) => ({ label: `Tema: ${THEMES[theme]}`, run: () => browser.run({ type: 'theme', theme }) }))
  ]

  return (
    <div className="flex h-full">
      <nav aria-label="Herramientas" className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-line bg-chrome py-3">
        <img src={logo} alt="" className="mb-3 size-8" draggable={false} />
        <IconButton rail label="Inspeccionar elementos" pressed={inspecting} disabled={tab.url === 'about:blank'} onClick={() => toggle('inspect')}>
          <SquareDashedMousePointer size={19} />
        </IconButton>
        <IconButton rail label="Simulador de dispositivos" pressed={devices} onClick={toggleDevices}>
          <MonitorSmartphone size={19} />
        </IconButton>
        <IconButton rail label="Panel de depuración (Ctrl+Shift+J)" pressed={debugging} onClick={() => setDebugging((on) => !on)}>
          <Bug size={19} />
        </IconButton>
        <span className="my-2 h-px w-6 bg-line" />
        <IconButton rail label="Proyecto" pressed={side === 'project'} onClick={() => toggle('project')}>
          <FolderCode size={19} />
        </IconButton>
        <IconButton rail label="Asistente de IA" pressed={side === 'ai'} onClick={() => toggle('ai')}>
          <Bot size={19} />
        </IconButton>
        <IconButton rail label="Extensiones" pressed={side === 'extensions'} onClick={() => toggle('extensions')}>
          <Puzzle size={19} />
        </IconButton>
        <span className="mt-auto" />
        <IconButton rail label="Ajustes" pressed={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}>
          <Settings size={19} />
        </IconButton>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col">
      <TabStrip tabs={state.tabs} activeId={state.activeId} />
      <Toolbar tab={tab}>
        <IconButton
          label="Añadir a marcadores"
          pressed={state.bookmarks.some((b) => b.url === tab.url)}
          disabled={tab.url === 'about:blank'}
          onClick={() => browser.run({ type: 'bookmark' })}
        >
          <Star size={16} />
        </IconButton>
      </Toolbar>
      {state.bookmarks.length > 0 && (
        <nav aria-label="Marcadores" className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-1">
          {state.bookmarks.map((bookmark) => (
            <button
              key={bookmark.url}
              type="button"
              title={bookmark.url}
              className="max-w-48 shrink-0 truncate rounded-md px-2 py-0.5 hover:bg-line"
              onClick={() => browser.run({ type: 'navigate', input: bookmark.url })}
            >
              {bookmark.title}
            </button>
          ))}
        </nav>
      )}
      {finding && !devices && !settingsOpen && <FindBar key={tab.id} found={state.found} onClose={() => setFinding(false)} />}
      <div className="flex min-h-0 flex-1">
        <Viewport hidden={settingsOpen || devices || palette}>
          {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
          {devices && (
            // Stays mounted under settings so the viewports are not reloaded.
            <div className={settingsOpen || palette ? 'hidden' : 'h-full'}>
              <DeviceWorkspace
                workspace={workspace}
                change={change}
                url={tab.url}
                selectedId={deviceId}
                onSelect={setDeviceId}
                showSettings={!inspecting}
              />
            </div>
          )}
          {settingsOpen && !palette && <SettingsPanel state={state} />}
          {!devices && !settingsOpen && !palette && (
            <Placeholder
              tab={tab}
              actions={[
                [<MonitorSmartphone size={22} />, 'Simular móvil y tablet', 'De uno en uno, con marco y zonas seguras', toggleDevices],
                [<FolderCode size={22} />, 'Abrir una carpeta de proyecto', 'Ejecútalo, mira los cambios de git, guarda estilos en el código', () => toggle('project')],
                [<Bot size={22} />, 'Preguntar al asistente', 'Con tu propia clave de API o un modelo local', () => toggle('ai')]
              ]}
            />
          )}
        </Viewport>
        {inspecting && !settingsOpen && tab.url !== 'about:blank' && (
          <ElementInspector key={`${tab.id}:${target}`} deviceId={target} onClose={() => setSide(null)} onSelection={setSelection} />
        )}
        {side === 'project' && <ProjectPanel project={project} onProject={setProject} />}
        {side === 'ai' && <AIPanel url={tab.url} selection={selection} />}
        {side === 'extensions' && <ExtensionsPanel />}
      </div>
      {debugging && <DebugPanel key={tab.id} url={tab.url} onClose={() => setDebugging(false)} />}
      {state.downloads.length > 0 && <DownloadBar downloads={state.downloads} />}
      </div>
    </div>
  )
}

function IconButton(props: { label: string; rail?: boolean; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ReactNode }) {
  const size = props.rail ? 'relative size-10 rounded-xl aria-pressed:before:absolute aria-pressed:before:-left-2 aria-pressed:before:h-5 aria-pressed:before:w-1 aria-pressed:before:rounded-r aria-pressed:before:bg-brand' : 'h-9 min-w-9 rounded-full'
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`flex shrink-0 items-center justify-center transition-colors hover:bg-line disabled:opacity-35 disabled:hover:bg-transparent aria-pressed:bg-accent/15 aria-pressed:text-accent ${size}`}
    >
      {props.children}
    </button>
  )
}

function TabStrip({ tabs, activeId }: { tabs: Tab[]; activeId: number }) {
  return (
    <div className="flex items-center gap-1.5 px-3 pt-2.5">
      <div role="tablist" aria-label="Pestañas del navegador" className="flex min-w-0 gap-1.5">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`flex h-9 w-52 min-w-0 items-center rounded-t-xl pr-1 transition-colors ${tab.id === activeId ? 'bg-surface font-medium shadow-[inset_0_2px_0_var(--accent)]' : 'text-muted hover:bg-surface/60'}`}
            onAuxClick={(e) => e.button === 1 && browser.run({ type: 'close', id: tab.id })}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab.id === activeId}
              title={tab.url}
              className="h-full min-w-0 flex-1 truncate pl-3 text-left"
              onClick={() => browser.run({ type: 'activate', id: tab.id })}
            >
              {tab.loading ? 'Cargando…' : tab.title}
            </button>
            <button
              type="button"
              aria-label={`Cerrar ${tab.title}`}
              className="grid size-6 place-items-center rounded hover:bg-line"
              onClick={() => browser.run({ type: 'close', id: tab.id })}
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
      <IconButton label="Nueva pestaña (Ctrl+T)" onClick={() => browser.run({ type: 'new' })}>
        <Plus size={16} />
      </IconButton>
    </div>
  )
}

function Toolbar({ tab, children }: { tab: Tab; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1 border-b border-line bg-surface px-3 py-2">
      <IconButton label="Atrás (Alt+Izquierda)" disabled={!tab.canGoBack} onClick={() => browser.run({ type: 'back' })}>
        <ArrowLeft size={16} />
      </IconButton>
      <IconButton label="Adelante (Alt+Derecha)" disabled={!tab.canGoForward} onClick={() => browser.run({ type: 'forward' })}>
        <ArrowRight size={16} />
      </IconButton>
      <IconButton
        label={tab.loading ? 'Detener' : 'Recargar (Ctrl+R)'}
        onClick={() => browser.run({ type: tab.loading ? 'stop' : 'reload' })}
      >
        {tab.loading ? <X size={16} /> : <RotateCw size={15} />}
      </IconButton>
      <IconButton label="Inicio" onClick={() => browser.run({ type: 'home' })}>
        <House size={16} />
      </IconButton>
      <AddressBar url={tab.url} />
      {children}
      <IconButton label="DevTools de la página (F12)" disabled={tab.url === 'about:blank'} onClick={() => browser.run({ type: 'devtools' })}>
        <Code size={16} />
      </IconButton>
    </div>
  )
}

function AddressBar({ url }: { url: string }) {
  const input = useRef<HTMLInputElement>(null)
  const shown = url === 'about:blank' ? '' : url
  const [draft, setDraft] = useState(shown)
  const [visits, setVisits] = useState<{ url: string; title: string }[]>([])
  useEffect(() => setDraft(shown), [shown])
  useEffect(() => browser.onFocusAddress(() => input.current?.select()), [])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    browser.run({ type: 'navigate', input: draft })
    input.current?.blur()
  }

  return (
    <form onSubmit={submit} className="relative mx-2 min-w-0 flex-1">
      <Search size={15} className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-muted" />
      <input
        ref={input}
        aria-label="Dirección"
        list="history"
        value={draft}
        spellCheck={false}
        placeholder="Busca o escribe una dirección — prueba localhost:3000"
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => {
          e.target.select()
          void services.history().then(setVisits)
        }}
        onKeyDown={(e) => e.key === 'Escape' && setDraft(shown)}
        className="h-9 w-full rounded-full border border-line bg-chrome pr-4 pl-10 select-text transition-shadow focus:border-accent focus:bg-surface focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_25%,transparent)] focus:outline-none"
      />
      <datalist id="history">
        {visits.map((visit) => (
          <option key={visit.url} value={visit.url}>
            {visit.title}
          </option>
        ))}
      </datalist>
    </form>
  )
}

/** Reserves the area where the main process draws the active page. */
function Viewport({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null)
  useEffect(() => {
    const element = ref.current!
    if (hidden) return browser.setBounds(null)
    const report = () => {
      const { x, y, width, height } = element.getBoundingClientRect()
      browser.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) })
    }
    const observer = new ResizeObserver(report)
    observer.observe(element)
    return () => observer.disconnect()
  }, [hidden])

  return (
    <main ref={ref} className="min-h-0 min-w-0 flex-1 overflow-auto bg-surface">
      {children}
    </main>
  )
}

type StartAction = [icon: ReactNode, title: string, hint: string, run: () => void]

function Placeholder({ tab, actions }: { tab: Tab; actions: StartAction[] }) {
  if (tab.error) {
    return (
      <div role="alert" className="grid h-full content-center justify-items-center gap-3 p-8 text-center">
        <h1 className="text-lg font-semibold">No se ha podido cargar la página</h1>
        <p className="text-muted select-text">
          {tab.url} — {tab.error}
        </p>
        <button type="button" className="rounded-md border border-line px-4 py-1.5 hover:bg-line" onClick={() => browser.run({ type: 'navigate', input: tab.url })}>
          Reintentar
        </button>
      </div>
    )
  }
  if (tab.url !== 'about:blank') return null
  return (
    <div className="grid h-full content-center justify-items-center gap-2 p-8 text-center">
      <img src={logo} alt="" className="size-20 drop-shadow-lg" draggable={false} />
      <h1 className="text-brand text-4xl font-bold tracking-tight">Qoinvo</h1>
      <p className="text-muted">Escribe arriba una dirección, un puerto local o la ruta absoluta de un archivo.</p>
      <div className="my-4 grid w-full max-w-2xl gap-3 sm:grid-cols-3">
        {actions.map(([icon, title, hint, run]) => (
          <button key={title} type="button" onClick={run} className="grid content-start justify-items-start gap-2 rounded-xl border border-line bg-chrome p-4 text-left transition-transform hover:-translate-y-0.5 hover:border-accent">
            <span className="text-accent">{icon}</span>
            <span className="font-semibold">{title}</span>
            <span className="text-muted">{hint}</span>
          </button>
        ))}
      </div>
      <p className="text-muted">Ctrl+K todas las órdenes · Ctrl+Shift+C inspeccionar · Ctrl + rueda zoom</p>
    </div>
  )
}

const THEMES: Record<Theme, string> = { system: 'Sistema', light: 'Claro', dark: 'Oscuro' }

function SettingsPanel({ state }: { state: State }) {
  const [home, setHome] = useState(state.home)
  const [custom, setCustom] = useState(state.customEngine)
  const [cleared, setCleared] = useState(false)
  return (
    <div className="mx-auto grid max-w-md gap-6 p-8">
      <h1 className="text-lg font-semibold">Ajustes</h1>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">Tema (se aplica también a las páginas)</legend>
        {(Object.keys(THEMES) as Theme[]).map((theme) => (
          <label key={theme} className="flex items-center gap-2">
            <input type="radio" name="theme" checked={state.theme === theme} onChange={() => browser.run({ type: 'theme', theme })} />
            {THEMES[theme]}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-2">
        <label htmlFor="engine" className="font-medium">
          Buscador
        </label>
        <select
          id="engine"
          value={state.engine}
          onChange={(e) => browser.run({ type: 'setEngine', id: e.target.value, custom })}
          className="h-9 rounded-lg border border-line bg-chrome px-2"
        >
          {ENGINES.map((engine) => (
            <option key={engine.id} value={engine.id}>
              {engine.name}
            </option>
          ))}
          <option value="custom">Personalizado (SearXNG, Kagi…)</option>
        </select>
        {state.engine === 'custom' && (
          <div className="flex gap-2">
            <input
              aria-label="Plantilla del buscador"
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder="https://mi-searx.org/search?q=%s"
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-chrome px-2 select-text"
            />
            <button
              type="button"
              disabled={!validTemplate(custom)}
              onClick={() => browser.run({ type: 'setEngine', id: 'custom', custom })}
              className="rounded-md border border-line px-3 hover:bg-line disabled:opacity-40"
            >
              Guardar
            </button>
          </div>
        )}
        <p className="text-muted">Todos son gratuitos y sin cuenta: se abre su página de resultados con tu búsqueda.</p>
      </div>
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          browser.run({ type: 'setHome', input: home })
        }}
      >
        <label htmlFor="home" className="font-medium">
          Página de inicio
        </label>
        <div className="flex gap-2">
          <input id="home" value={home} onChange={(e) => setHome(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-line bg-chrome px-2 select-text" />
          <button type="submit" className="rounded-md border border-line px-3 hover:bg-line">
            Guardar
          </button>
        </div>
        <p className="text-muted">Guardada: {state.home}</p>
      </form>
      <button
        type="button"
        className="justify-self-start rounded-md border border-line px-3 py-1.5 hover:bg-line"
        onClick={() => {
          browser.run({ type: 'clearHistory' })
          setCleared(true)
        }}
      >
        {cleared ? 'Historial borrado' : 'Borrar historial'}
      </button>
    </div>
  )
}
