import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Bot, Bug, Code, Eraser, FolderCode, House, MonitorSmartphone, Plus, Puzzle, RotateCw, Search, Settings, SquareDashedMousePointer, Star, VenetianMask, Volume2, VolumeX, X } from 'lucide-react'
import { ExtensionsPanel } from './ExtensionsPanel'
import { TAB_GROUPS, type Api, type State, type Tab, type Theme } from '../shared/ipc'
import { COLOR_PRESETS, COLOR_VARIABLES, colorVars, type Colors } from '../shared/colors'
import { services, type Project } from '../shared/services'
import { AIPanel, type Selection } from './AIPanel'
import { AISettingsForm } from './AISettings'
import { DownloadBar, FindBar } from './BrowserBars'
import { CommandPalette, type PaletteCommand } from './CommandPalette'
import { DebugPanel } from './DebugPanel'
import { ProjectPanel } from './ProjectPanel'
import { activeDevice, DeviceWorkspace, useWorkspace } from './Devices'
import { ElementInspector } from './ElementInspector'
import logo from '../../build/icon.svg'
import { ENGINES, validTemplate } from '../shared/url'
import { EngineSetup } from './EngineSetup'
import { Library, type LibraryView } from './Library'
import { isRtl, LANGUAGES, setLanguage, tr } from '../shared/i18n'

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

/** Applies the user's palette to the document; an empty palette restores the stylesheet's own. */
function useColors(colors: Colors | undefined): void {
  const accent = colors?.accent ?? ''
  const highlight = colors?.highlight ?? ''
  useEffect(() => {
    const root = document.documentElement.style
    for (const name of COLOR_VARIABLES) root.removeProperty(name)
    for (const [name, value] of Object.entries(colorVars({ accent, highlight }))) root.setProperty(name, value)
  }, [accent, highlight])
}

export function App() {
  const state = useBrowserState()
  useColors(state?.colors)
  // Set before the tree renders, so every tr() below already speaks the chosen language.
  if (state) setLanguage(state.language)
  const language = state?.language
  useEffect(() => {
    if (!language) return
    document.documentElement.lang = language
    document.documentElement.dir = isRtl(language) ? 'rtl' : 'ltr'
  }, [language])
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [workspace, change] = useWorkspace()
  const [side, setSide] = useState<'inspect' | 'project' | 'ai' | 'extensions' | 'library' | null>(null)
  const [libraryView, setLibraryView] = useState<LibraryView>('history')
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
        else if (action === 'history' || action === 'downloads' || action === 'bookmarks') {
          setLibraryView(action)
          setSide('library')
        } else if (action === 'debug') setDebugging((open) => !open)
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
  const setup = !state.engineChosen
  const toggleDevices = () => {
    setSettingsOpen(false)
    change((w) => ({ ...w, mode: devices ? 'browser' : 'devices' }))
  }

  const target = devices ? (activeDevice(workspace, deviceId)?.id ?? null) : null

  const commands: PaletteCommand[] = [
    { label: tr('Nueva pestaña'), run: () => browser.run({ type: 'new' }) },
    { label: tr('Nueva pestaña privada'), run: () => browser.run({ type: 'newPrivate' }) },
    { label: tr('Cerrar pestaña'), run: () => browser.run({ type: 'close', id: tab.id }) },
    { label: tr('Reabrir pestaña cerrada'), run: () => browser.run({ type: 'reopen' }) },
    { label: tr('Imprimir la página'), run: () => browser.run({ type: 'print' }) },
    { label: tr('Guardar la página como PDF'), run: () => browser.run({ type: 'pdf' }) },
    { label: tr('Modo lectura (alternar)'), run: () => browser.run({ type: 'reader' }) },
    { label: tr('Copiar la dirección de la página'), run: () => browser.run({ type: 'copyUrl' }) },
    ...state.tabs.filter((t) => t.id !== tab.id).map((t) => ({ label: tr('Ir a la pestaña: {title}', { title: t.title }), run: () => browser.run({ type: 'activate', id: t.id }) })),
    { label: tr('Recargar'), run: () => browser.run({ type: 'reload' }) },
    { label: tr('Ir al inicio'), run: () => browser.run({ type: 'home' }) },
    { label: tr('Buscar en la página'), run: () => setFinding(true) },
    { label: tr('Inspector de elementos'), run: () => toggle('inspect') },
    { label: tr('Simulador de dispositivos'), run: toggleDevices },
    { label: tr('Panel de depuración'), run: () => setDebugging((open) => !open) },
    { label: tr('Panel de proyecto'), run: () => toggle('project') },
    { label: tr('Asistente de IA'), run: () => toggle('ai') },
    { label: tr('Extensiones'), run: () => toggle('extensions') },
    { label: tr('Historial'), run: () => { setLibraryView('history'); setSide('library') } },
    { label: tr('Marcadores'), run: () => { setLibraryView('bookmarks'); setSide('library') } },
    { label: tr('Descargas'), run: () => { setLibraryView('downloads'); setSide('library') } },
    { label: tr('Añadir esta página a marcadores'), run: () => browser.run({ type: 'bookmark' }) },
    { label: tr('Abrir ajustes'), run: () => setSettingsOpen(true) },
    { label: tr('DevTools de la página'), run: () => browser.run({ type: 'devtools' }) },
    ...(['system', 'light', 'dark'] as const).map((theme) => ({ label: tr('Tema: {theme}', { theme: tr(THEMES[theme]) }), run: () => browser.run({ type: 'theme', theme }) }))
  ]

  return (
    <div className="flex h-full flex-col">
      <TabStrip tabs={state.tabs} activeId={state.activeId} />
      <Toolbar tab={tab}>
        <IconButton
          label={tr("Añadir a marcadores")}
          pressed={state.bookmarks.some((b) => b.url === tab.url)}
          disabled={tab.url === 'about:blank'}
          onClick={() => browser.run({ type: 'bookmark' })}
        >
          <Star size={16} />
        </IconButton>
        <span className="mx-1 h-5 w-px bg-line" />
        <IconButton label={tr("Inspeccionar elementos")} pressed={inspecting} disabled={tab.url === 'about:blank'} onClick={() => toggle('inspect')}>
          <SquareDashedMousePointer size={16} />
        </IconButton>
        <IconButton label={tr("Simulador de dispositivos")} pressed={devices} onClick={toggleDevices}>
          <MonitorSmartphone size={16} />
        </IconButton>
        <IconButton label={tr("Panel de depuración (Ctrl+Shift+J)")} pressed={debugging} onClick={() => setDebugging((on) => !on)}>
          <Bug size={16} />
        </IconButton>
        <IconButton label={tr("Proyecto")} pressed={side === 'project'} onClick={() => toggle('project')}>
          <FolderCode size={16} />
        </IconButton>
        <IconButton label={tr("Asistente de IA")} pressed={side === 'ai'} onClick={() => toggle('ai')}>
          <Bot size={16} />
        </IconButton>
        <IconButton label={tr("Extensiones")} pressed={side === 'extensions'} onClick={() => toggle('extensions')}>
          <Puzzle size={16} />
        </IconButton>
        <IconButton label={tr("Ajustes")} pressed={settingsOpen} onClick={() => setSettingsOpen((open) => !open)}>
          <Settings size={16} />
        </IconButton>
      </Toolbar>
      {state.bookmarks.length > 0 && (
        <nav aria-label={tr("Marcadores")} className="flex gap-1 overflow-x-auto border-b border-line bg-surface px-2 py-1">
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
        <Viewport hidden={settingsOpen || devices || palette || setup}>
          {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
          {setup && !palette && <EngineSetup />}
          {devices && (
            // Stays mounted under settings so the viewports are not reloaded.
            <div className={settingsOpen || palette || setup ? 'hidden' : 'h-full'}>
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
          {settingsOpen && !palette && !setup && <SettingsPanel state={state} />}
          {!devices && !settingsOpen && !palette && !setup && (
            <Placeholder
              tab={tab}
              actions={[
                [<MonitorSmartphone size={22} />, tr('Simular móvil y tablet'), tr('De uno en uno, con marco y zonas seguras'), toggleDevices],
                [<FolderCode size={22} />, tr('Abrir una carpeta de proyecto'), tr('Ejecútalo, mira los cambios de git, guarda estilos en el código'), () => toggle('project')],
                [<Bot size={22} />, tr('Preguntar al asistente'), tr('Con tu propia clave de API o un modelo local'), () => toggle('ai')]
              ]}
            />
          )}
        </Viewport>
        {inspecting && !settingsOpen && tab.url !== 'about:blank' && (
          <ElementInspector key={`${tab.id}:${target}`} deviceId={target} onClose={() => setSide(null)} onSelection={setSelection} />
        )}
        {side === 'project' && <ProjectPanel project={project} onProject={setProject} />}
        {side === 'ai' && <AIPanel url={tab.url} selection={selection} onConfigure={() => setSettingsOpen(true)} />}
        {side === 'extensions' && <ExtensionsPanel />}
        {side === 'library' && <Library view={libraryView} onView={setLibraryView} bookmarks={state.bookmarks} downloads={state.downloads} onClose={() => setSide(null)} />}
      </div>
      {debugging && <DebugPanel key={tab.id} url={tab.url} onClose={() => setDebugging(false)} />}
      {state.downloads.length > 0 && <DownloadBar downloads={state.downloads} />}
    </div>
  )
}

function IconButton(props: { label: string; onClick: () => void; disabled?: boolean; pressed?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
      className={`flex shrink-0 items-center justify-center transition-colors hover:bg-line disabled:opacity-35 disabled:hover:bg-transparent aria-pressed:bg-accent/15 aria-pressed:text-accent h-9 min-w-9 rounded-full`}
    >
      {props.children}
    </button>
  )
}

function TabStrip({ tabs, activeId }: { tabs: Tab[]; activeId: number }) {
  const strip = useRef<HTMLDivElement>(null)
  // With many tabs the strip scrolls; the active one is brought into view.
  useEffect(() => {
    strip.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId, tabs.length])
  return (
    <div className="flex items-center gap-1.5 px-3 pt-2.5">
      <img src={logo} alt="" className="mr-1 size-6" draggable={false} />
      {/* The tabs live beside their close buttons, so the tablist claims them with aria-owns instead of containing them. */}
      <div role="tablist" aria-label={tr("Pestañas del navegador")} aria-owns={tabs.map((t) => `tab-${t.id}`).join(' ')} className="absolute size-0 overflow-hidden" />
      <div ref={strip} className="flex min-w-0 gap-1.5 overflow-x-auto [scrollbar-width:none]">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`flex h-9 shrink-0 ${tab.pinned ? 'w-24' : 'w-52'} min-w-0 items-center rounded-t-xl pr-1 transition-colors ${tab.id === activeId ? 'bg-surface font-medium shadow-[inset_0_2px_0_var(--accent2)]' : 'text-muted hover:bg-surface/60'}`}
            data-group={tab.group}
            style={tab.group && TAB_GROUPS[tab.group] ? { boxShadow: `${tab.id === activeId ? 'inset 0 2px 0 var(--accent2), ' : ''}inset 0 -3px 0 ${TAB_GROUPS[tab.group]!.color}` } : undefined}
            draggable
            onDragStart={(e) => e.dataTransfer.setData('text/tab', String(tab.id))}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const id = Number(e.dataTransfer.getData('text/tab'))
              if (id && id !== tab.id) browser.run({ type: 'moveTab', id, to: tabs.findIndex((t) => t.id === tab.id) })
            }}
            onContextMenu={(e) => {
              e.preventDefault()
              browser.run({ type: 'tabMenu', id: tab.id })
            }}
            onAuxClick={(e) => e.button === 1 && browser.run({ type: 'close', id: tab.id })}
          >
            <button
              type="button"
              id={`tab-${tab.id}`}
              role="tab"
              aria-selected={tab.id === activeId}
              title={tab.url}
              className="flex h-full min-w-0 flex-1 items-center gap-1.5 pl-3 text-left"
              onClick={() => browser.run({ type: 'activate', id: tab.id })}
            >
              {tab.private && <VenetianMask size={14} aria-label={tr("Pestaña privada")} className="shrink-0 text-accent" />}
              {tab.favicon && !tab.private && <img src={tab.favicon} alt="" className="size-4 shrink-0" draggable={false} />}
              <span className="truncate">{tab.loading ? tr('Cargando…') : tab.title}</span>
            </button>
            {(tab.audible || tab.muted) && (
              <button
                type="button"
                aria-label={tab.muted ? tr('Activar sonido') : tr('Silenciar pestaña')}
                className="grid size-6 place-items-center rounded hover:bg-line"
                onClick={() => browser.run({ type: 'mute', id: tab.id })}
              >
                {tab.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              </button>
            )}
            {!tab.pinned && <button
              type="button"
              aria-label={tr('Cerrar {title}', { title: tab.title })}
              className="grid size-6 place-items-center rounded hover:bg-line"
              onClick={() => browser.run({ type: 'close', id: tab.id })}
            >
              <X size={13} />
            </button>}
          </div>
        ))}
      </div>
      <IconButton label={tr("Nueva pestaña (Ctrl+T)")} onClick={() => browser.run({ type: 'new' })}>
        <Plus size={16} />
      </IconButton>
    </div>
  )
}

function Toolbar({ tab, children }: { tab: Tab; children: ReactNode }) {
  return (
    <div className="flex items-center gap-1 border-b border-line bg-surface px-3 py-2">
      <IconButton label={tr("Atrás (Alt+Izquierda)")} disabled={!tab.canGoBack} onClick={() => browser.run({ type: 'back' })}>
        <ArrowLeft size={16} />
      </IconButton>
      <IconButton label={tr("Adelante (Alt+Derecha)")} disabled={!tab.canGoForward} onClick={() => browser.run({ type: 'forward' })}>
        <ArrowRight size={16} />
      </IconButton>
      <IconButton
        label={tab.loading ? tr('Detener') : tr('Recargar (Ctrl+R)')}
        onClick={() => browser.run({ type: tab.loading ? 'stop' : 'reload' })}
      >
        {tab.loading ? <X size={16} /> : <RotateCw size={15} />}
      </IconButton>
      <IconButton label={tr("Vaciar caché y recargar")} disabled={tab.url === 'about:blank'} onClick={() => browser.run({ type: 'clearCache' })}>
        <Eraser size={15} />
      </IconButton>
      <IconButton label={tr("Inicio")} onClick={() => browser.run({ type: 'home' })}>
        <House size={16} />
      </IconButton>
      <AddressBar url={tab.url} />
      {children}
      <IconButton label={tr("DevTools de la página (F12)")} disabled={tab.url === 'about:blank'} onClick={() => browser.run({ type: 'devtools' })}>
        <Code size={16} />
      </IconButton>
    </div>
  )
}

/** Idle address bar shows just the site, like Chrome; the full URL appears while editing. */
const site = (url: string): string => {
  try {
    const { protocol, host } = new URL(url)
    return /^https?:$/.test(protocol) ? host.replace(/^www\./, '') : url
  } catch {
    return url
  }
}

function AddressBar({ url }: { url: string }) {
  const input = useRef<HTMLInputElement>(null)
  const shown = url === 'about:blank' ? '' : url
  const [draft, setDraft] = useState(shown)
  const [focused, setFocused] = useState(false)
  const focusedByClick = useRef(false)
  const [visits, setVisits] = useState<{ url: string; title: string }[]>([])
  useEffect(() => setDraft(shown), [shown])
  useEffect(() => browser.onFocusAddress(() => input.current?.select()), [])
  useEffect(() => { if (focused) input.current?.select() }, [focused])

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
        aria-label={tr("Dirección")}
        list="history"
        value={focused ? draft : site(shown)}
        spellCheck={false}
        placeholder={tr("Busca o escribe una dirección — prueba localhost:3000")}
        onChange={(e) => setDraft(e.target.value)}
        // Selecting everything on focus must survive the mouse-up of the same click, or the link cannot be copied.
        onMouseDown={(e) => { focusedByClick.current = document.activeElement !== e.currentTarget }}
        onMouseUp={(e) => { if (focusedByClick.current) e.preventDefault(); focusedByClick.current = false }}
        onFocus={() => {
          setFocused(true)
          void services.history().then(setVisits)
        }}
        onBlur={() => { setFocused(false); setDraft(shown) }}
        onKeyDown={(e) => e.key === 'Escape' && setDraft(shown)}
        className="h-9 w-full rounded-full border border-line bg-chrome pr-4 pl-10 select-text transition-shadow focus:border-accent focus:bg-surface focus:shadow-[0_0_0_3px_color-mix(in_oklab,var(--accent)_25%,transparent)] focus:outline-none"
      />
      <datalist id="history">
        {/* One suggestion per site, shown without path or query. */}
        {[...new Map(visits.map((visit) => [site(visit.url), visit])).values()].map((visit) => (
          <option key={site(visit.url)} value={site(visit.url)}>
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
  const [recent, setRecent] = useState<{ url: string; title: string }[]>([])
  useEffect(() => {
    void services.history().then((all) => setRecent(all.slice(0, 8)))
  }, [])
  if (tab.error) {
    return (
      <div role="alert" className="grid h-full content-center justify-items-center gap-3 p-8 text-center">
        <h1 className="text-lg font-semibold">{tr("No se ha podido cargar la página")}</h1>
        <p className="text-muted select-text">
          {tab.url} — {tab.error}
        </p>
        <button type="button" className="rounded-md border border-line px-4 py-1.5 hover:bg-line" onClick={() => browser.run({ type: 'navigate', input: tab.url })}>
          {tr('Reintentar')}
        </button>
      </div>
    )
  }
  if (tab.url !== 'about:blank') return null
  return (
    <div className="grid h-full content-center justify-items-center gap-2 p-8 text-center">
      <img src={logo} alt="" className="size-20 drop-shadow-lg" draggable={false} />
      <h1 className="text-brand text-4xl font-bold tracking-tight">{tr("Qoinvo")}</h1>
      <p className="text-muted">{tr("Escribe arriba una dirección, un puerto local o la ruta absoluta de un archivo.")}</p>
      <div className="my-4 grid w-full max-w-2xl gap-3 sm:grid-cols-3">
        {actions.map(([icon, title, hint, run]) => (
          <button key={title} type="button" onClick={run} className="grid content-start justify-items-start gap-2 rounded-xl border border-line bg-chrome p-4 text-left transition-transform hover:-translate-y-0.5 hover:border-accent">
            <span className="text-accent">{icon}</span>
            <span className="font-semibold">{title}</span>
            <span className="text-muted">{hint}</span>
          </button>
        ))}
      </div>
      {recent.length > 0 && (
        <nav aria-label={tr("Visitadas recientemente")} className="grid w-full max-w-2xl gap-2 sm:grid-cols-4">
          {recent.map((visit) => (
            <button key={visit.url} type="button" title={visit.url} onClick={() => browser.run({ type: 'navigate', input: visit.url })} className="truncate rounded-md border border-line px-2 py-2 text-left hover:border-accent">
              {visit.title || visit.url}
            </button>
          ))}
        </nav>
      )}
      <p className="mt-3 text-muted">{tr("Ctrl+K todas las órdenes · Ctrl+Shift+C inspeccionar · Ctrl + rueda zoom")}</p>
    </div>
  )
}

const THEMES: Record<Theme, string> = { system: 'Sistema', light: 'Claro', dark: 'Oscuro' }

/** The interface language: every translation ships inside the app, so changing it needs no download. */
function LanguagePicker({ current }: { current: string }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-medium">{tr('Idioma')}</legend>
      <select
        aria-label={tr('Idioma')}
        value={current}
        onChange={(e) => browser.run({ type: 'language', language: e.target.value })}
        className="h-9 rounded-lg border border-line bg-chrome px-2"
      >
        {LANGUAGES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </select>
    </fieldset>
  )
}

/** Passwords kept encrypted by the operating system. No autofill: you copy them, and the clipboard is emptied after 30 s. */
function Passwords() {
  const [state, setState] = useState({ available: true, items: [] as { id: string; site: string; username: string }[] })
  const [site, setSite] = useState('')
  const [user, setUser] = useState('')
  const [secret, setSecret] = useState('')
  const [note, setNote] = useState('')
  useEffect(() => {
    void services.passwords().then(setState)
  }, [])
  const fail = (reason: unknown) => setNote(reason instanceof Error ? reason.message : String(reason))
  const input = 'h-8 min-w-0 rounded-md border border-line bg-chrome px-2 select-text'
  const btn = 'rounded-md border border-line px-3 py-1 hover:bg-line disabled:opacity-40'
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-medium">{tr("Contraseñas")}</legend>
      {!state.available ? (
        <p className="text-muted">{tr("Este sistema no ofrece un llavero seguro, así que Qoinvo no guarda contraseñas aquí.")}</p>
      ) : (
        <>
          <p className="text-muted">{tr("Se cifran con el llavero de tu sistema. No se rellenan solas en las páginas: las copias, y el portapapeles se vacía a los 30 segundos.")}</p>
          {state.items.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 flex-1 truncate">{item.site} · {item.username}</span>
              <button type="button" className={btn} onClick={() => void services.copyUsername(item.id).then(() => setNote(tr('Usuario copiado')), fail)}>{tr("Copiar usuario")}</button>
              <button type="button" className={btn} onClick={() => void services.copyPassword(item.id).then(() => setNote(tr('Contraseña copiada; se borra en 30 s')), fail)}>{tr("Copiar contraseña")}</button>
              <button type="button" aria-label={tr('Quitar {site} {user}', { site: item.site, user: item.username })} className={btn} onClick={() => void services.removePassword(item.id).then((items) => setState({ ...state, items }), fail)}>✕</button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2">
            <input aria-label={tr("Sitio")} placeholder={tr("sitio.com")} value={site} onChange={(e) => setSite(e.target.value)} className={`${input} w-40`} />
            <input aria-label={tr("Usuario")} placeholder={tr("usuario")} value={user} onChange={(e) => setUser(e.target.value)} className={`${input} w-40`} />
            <input aria-label={tr("Contraseña")} type="password" autoComplete="off" placeholder={tr("contraseña")} value={secret} onChange={(e) => setSecret(e.target.value)} className={`${input} w-40`} />
            <button
              type="button"
              className={btn}
              disabled={!site || !user || !secret}
              onClick={() => void services.savePassword(site, user, secret).then((items) => (setState({ ...state, items }), setSite(''), setUser(''), setSecret(''), setNote(tr('Guardada'))), fail)}
            >
              {tr("Guardar")}
            </button>
          </div>
        </>
      )}
      <p role="status" className="text-muted">{note}</p>
    </fieldset>
  )
}

/** Separate profiles: each opens its own window with its own cookies, history and bookmarks. */
function Profiles() {
  const [info, setInfo] = useState({ current: '', all: [] as string[] })
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    void services.profiles().then(setInfo)
  }, [])
  const open = (target: string) =>
    void services.openProfile(target).then(
      () => (setError(''), setName(''), services.profiles().then(setInfo)),
      (reason: unknown) => setError(reason instanceof Error ? reason.message : String(reason))
    )
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-medium">{tr("Perfiles")}</legend>
      <p className="text-muted">
        {info.current ? tr('Estás en el perfil «{name}».', { name: info.current }) : tr('Estás en el perfil principal.')} {tr('Cada perfil guarda aparte sus cookies, historial y marcadores, y se abre en otra ventana.')}
      </p>
      {info.all.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {info.all.map((p) => (
            <button key={p} type="button" className="rounded-md border border-line px-3 py-1 hover:bg-line" onClick={() => open(p)}>
              {tr('Abrir «{name}»', { name: p })}
            </button>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          aria-label={tr("Nombre del perfil nuevo")}
          placeholder={tr("trabajo, cliente-a…")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-chrome px-2 select-text"
        />
        <button type="button" disabled={!name.trim()} className="rounded-md border border-line px-3 hover:bg-line disabled:opacity-40" onClick={() => open(name)}>
          {tr("Crear y abrir")}
        </button>
      </div>
      {error && <p role="alert" className="text-red-600">{error}</p>}
    </fieldset>
  )
}

/** Ad and tracker blocking: off by default, one switch, and it says how much it has stopped. */
function Blocker() {
  const [info, setInfo] = useState({ enabled: false, blocked: 0 })
  useEffect(() => {
    void services.blocker().then(setInfo)
  }, [])
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-2 font-medium">{tr("Privacidad")}</legend>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={info.enabled}
          onChange={(e) => {
            setInfo({ ...info, enabled: e.target.checked })
            void services.setBlocker(e.target.checked)
          }}
        />
        {tr("Bloquear anuncios y rastreadores de terceros")}
      </label>
      <p className="text-muted">
        {tr("Cancela las peticiones a una lista corta de redes publicitarias y de analítica. Las páginas que abres nunca se bloquean.")}
        {info.enabled && ` ${tr('Bloqueadas en esta sesión: {n}.', { n: info.blocked })}`}
      </p>
    </fieldset>
  )
}

function SettingsPanel({ state }: { state: State }) {
  const [home, setHome] = useState(state.home)
  const [custom, setCustom] = useState(state.customEngine)
  const [note, setNote] = useState('')
  const checkUpdate = (): void => {
    setNote(tr('Buscando…'))
    void services
      .checkUpdate()
      .then((info) => {
        if (info.newer) {
          setNote(tr('Hay una versión nueva: {latest} (tienes {current}). Se abre la página de descarga.', { latest: info.latest ?? '', current: info.current }))
          browser.run({ type: 'navigate', input: info.url })
        } else setNote(info.latest ? tr('Estás al día ({current}).', { current: info.current }) : tr('No hay versiones publicadas todavía (tienes {current}).', { current: info.current }))
      })
      .catch((error: Error) => setNote(tr('No se pudo comprobar: {error}', { error: error.message })))
  }
  const importBookmarks = () =>
    void services.importBookmarks().then((added) => setNote(added ? tr('{n} marcadores importados', { n: added }) : tr('No se importó ningún marcador nuevo')))
  return (
    <div className="mx-auto grid max-w-md gap-6 p-8">
      <h1 className="text-lg font-semibold">{tr("Ajustes")}</h1>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">{tr("Tema (se aplica también a las páginas)")}</legend>
        {(Object.keys(THEMES) as Theme[]).map((theme) => (
          <label key={theme} className="flex items-center gap-2">
            <input type="radio" name="theme" checked={state.theme === theme} onChange={() => browser.run({ type: 'theme', theme })} />
            {tr(THEMES[theme])}
          </label>
        ))}
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-medium">{tr("Colores del navegador")}</legend>
        <div className="flex flex-wrap gap-2">
          {COLOR_PRESETS.map((preset) => {
            const active = preset.accent === state.colors.accent && preset.highlight === state.colors.highlight
            return (
              <button
                key={preset.name}
                type="button"
                aria-pressed={active}
                onClick={() => browser.run({ type: 'setColors', colors: { accent: preset.accent, highlight: preset.highlight } })}
                className="flex items-center gap-2 rounded-md border border-line px-2 py-1 hover:bg-line aria-pressed:border-accent aria-pressed:font-medium"
              >
                <span aria-hidden className="size-3.5 rounded-full border border-line" style={{ background: preset.accent || '#407a52' }} />
                {tr(preset.name)}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2">
            {tr("Principal")}
            <input
              type="color"
              aria-label={tr("Color principal")}
              value={state.colors.accent || '#407a52'}
              onChange={(e) => browser.run({ type: 'setColors', colors: { ...state.colors, accent: e.target.value } })}
            />
          </label>
          <label className="flex items-center gap-2">
            {tr("Resalte")}
            <input
              type="color"
              aria-label={tr("Color de resalte")}
              value={state.colors.highlight || '#ffa400'}
              onChange={(e) => browser.run({ type: 'setColors', colors: { ...state.colors, highlight: e.target.value } })}
            />
          </label>
        </div>
        <p className="text-muted">{tr("El color principal tiñe también los fondos. Elige uno con buen contraste con el texto.")}</p>
      </fieldset>
      <LanguagePicker current={state.language} />
      <Passwords />
      <Profiles />
      <Blocker />
      <AISettingsForm />
      <div className="grid gap-2">
        <label htmlFor="engine" className="font-medium">
          {tr("Buscador")}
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
          <option value="custom">{tr("Personalizado (SearXNG, Kagi…)")}</option>
        </select>
        {state.engine === 'custom' && (
          <div className="flex gap-2">
            <input
              aria-label={tr("Plantilla del buscador")}
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              placeholder={tr("https://mi-searx.org/search?q=%s")}
              className="h-8 min-w-0 flex-1 rounded-md border border-line bg-chrome px-2 select-text"
            />
            <button
              type="button"
              disabled={!validTemplate(custom)}
              onClick={() => browser.run({ type: 'setEngine', id: 'custom', custom })}
              className="rounded-md border border-line px-3 hover:bg-line disabled:opacity-40"
            >
              {tr("Guardar")}
            </button>
          </div>
        )}
        <p className="text-muted">{tr("Todos son gratuitos y sin cuenta: se abre su página de resultados con tu búsqueda.")}</p>
      </div>
      <form
        className="grid gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          browser.run({ type: 'setHome', input: home })
        }}
      >
        <label htmlFor="home" className="font-medium">
          {tr("Página de inicio")}
        </label>
        <div className="flex gap-2">
          <input id="home" value={home} onChange={(e) => setHome(e.target.value)} className="h-8 min-w-0 flex-1 rounded-md border border-line bg-chrome px-2 select-text" />
          <button type="submit" className="rounded-md border border-line px-3 hover:bg-line">
            {tr("Guardar")}
          </button>
        </div>
        <p className="text-muted">{tr('Guardada:')} {state.home}</p>
      </form>
      <div className="grid gap-2">
        <h2 className="font-medium">{tr("Datos")}</h2>
        <div className="flex flex-wrap gap-2">
          {(
            [
              [tr('Borrar historial'), () => browser.run({ type: 'clearHistory' }), tr('Historial borrado')],
              [tr('Borrar cookies y caché'), () => browser.run({ type: 'clearData' }), tr('Cookies y caché borrados')],
              [tr('Importar marcadores…'), importBookmarks, ''],
              [tr('Exportar marcadores…'), () => void services.exportBookmarks().then((saved) => saved && setNote(tr('Marcadores exportados'))), ''],
              [tr('Buscar actualizaciones'), checkUpdate, '']
            ] as const
          ).map(([label, run, done]) => (
            <button
              key={label}
              type="button"
              className="rounded-md border border-line px-3 py-1.5 hover:bg-line"
              onClick={() => {
                run()
                if (done) setNote(done)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <p role="status" className="min-h-5 text-muted">
          {note || tr('Importa el archivo HTML que exportan Chrome, Firefox, Edge o Brave.')}
        </p>
      </div>
    </div>
  )
}
