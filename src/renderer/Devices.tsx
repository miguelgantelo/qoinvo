import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Camera, Maximize2, Monitor, RotateCw, Smartphone, Tablet, X } from 'lucide-react'
import { errorText, services } from '../shared/services'
import { framed, INNER_RADIUS, OUTER_RADIUS, SHAPES } from './frame'
import { BEZEL, BUILTIN_PRESETS, MARKET_PRESETS,clamp, createDevice, fitZoom, kindOf, rotate, safeArea, type Cutout, type Device, type Preset, type Workspace } from '../shared/workspace'
import { tr } from '../shared/i18n'

const ICONS = { phone: Smartphone, tablet: Tablet, screen: Monitor }

/** The one device being simulated, unless all are being compared. */
const single = (workspace: Workspace): Device | undefined =>
  workspace.compare ? undefined : (workspace.devices.find((d) => d.id === workspace.focusedId) ?? workspace.devices[0])

type Change = (update: (workspace: Workspace) => Workspace) => void

export function useWorkspace(): [Workspace | null, Change] {
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  useEffect(() => void window.browser.getWorkspace().then(setWorkspace), [])
  useEffect(() => {
    if (workspace) window.browser.saveWorkspace(workspace)
  }, [workspace])
  return [workspace, (update) => setWorkspace((current) => current && update(current))]
}

/** Follows the pointer until release; viewports ignore the mouse meanwhile. */
function drag(event: ReactPointerEvent, move: (dx: number, dy: number) => void): void {
  if (event.button !== 0) return
  event.preventDefault()
  const start = { x: event.clientX, y: event.clientY }
  const onMove = (e: PointerEvent) => move(e.clientX - start.x, e.clientY - start.y)
  const stop = () => {
    document.body.classList.remove('dragging')
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', stop)
  }
  document.body.classList.add('dragging')
  addEventListener('pointermove', onMove)
  addEventListener('pointerup', stop)
}

const patchDevice = (change: Change, id: string, patch: (d: Device) => Device) =>
  change((w) => ({ ...w, devices: w.devices.map((d) => (d.id === id ? patch(d) : d)) }))

/** The device that settings and the inspector apply to. */
export const activeDevice = (workspace: Workspace, selectedId: string | null): Device | undefined =>
  single(workspace) ??
  workspace.devices.find((d) => d.id === selectedId) ??
  workspace.devices[0]

interface WorkspaceProps {
  workspace: Workspace
  change: Change
  url: string
  selectedId: string | null
  onSelect: (id: string) => void
  showSettings: boolean
}

export function DeviceWorkspace({ workspace, change, url, selectedId, onSelect, showSettings }: WorkspaceProps) {
  const canvas = useRef<HTMLDivElement>(null)
  const focused = single(workspace)
  // Zoom and offset of the single simulator, relative to "fitted and centred".
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 })
  const selected = activeDevice(workspace, selectedId)

  const [size, setSize] = useState({ width: 0, height: 0 })
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setSize(entry!.contentRect))
    observer.observe(canvas.current!)
    return () => observer.disconnect()
  }, [])

  // A single device is centred and fitted; the saved canvas position is untouched.
  const frame = focused ? BEZEL[kindOf(focused)] * 2 : 0
  const fit = focused ? fitZoom([{ ...focused, x: 0, y: 0, width: focused.width + frame, height: focused.height + frame }], size.width, size.height) : 1
  const zoom = focused ? clamp(fit * view.scale, 0.1, 2, 1) : workspace.zoom
  const pan = focused
    ? { x: (size.width - (focused.width + frame) * zoom) / 2 + view.x, y: Math.max(40, (size.height - (focused.height + frame) * zoom) / 2) + view.y }
    : workspace.pan

  const add = (preset: Preset) =>
    change((w) => {
      const device = createDevice(preset, w.devices)
      return { ...w, focusedId: device.id, devices: [...w.devices, device] }
    })
  const remove = (id: string) =>
    change((w) => ({ ...w, focusedId: w.focusedId === id ? null : w.focusedId, devices: w.devices.filter((d) => d.id !== id) }))
  const setZoom = (value: number) => {
    if (focused) setView((v) => ({ ...v, scale: clamp(value / fit, 0.2, 5, v.scale) }))
    else change((w) => ({ ...w, zoom: clamp(value, 0.1, 2, w.zoom) }))
  }
  const fitAll = () => {
    setView({ scale: 1, x: 0, y: 0 })
    if (!focused) change((w) => ({ ...w, pan: { x: 40, y: 60 }, zoom: fitZoom(w.devices, size.width - 80, size.height - 40) }))
  }
  useEffect(() => setView({ scale: 1, x: 0, y: 0 }), [focused?.id])

  useEffect(
    () =>
      window.browser.onMenu((action) => {
        if (action === 'zoom-in') setZoom(zoom * 1.1)
        if (action === 'zoom-out') setZoom(zoom / 1.1)
        if (action === 'zoom-reset') fitAll()
      }),
    [zoom, fit, focused?.id]
  )
  const [status, setStatus] = useState('')
  // ponytail: no full-page shot here, CDP tiles pages under device emulation (tabs still have it in the debug panel)
  const shoot = (device: Device) => {
    setStatus(tr('Capturando…'))
    const save = async () => {
      const shot = await services.capture(device.id, false)
      const name = `${device.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.png`
      const saved = await services.saveFile(name, await framed(shot, device), true)
      setStatus(saved ? tr('Captura guardada') : '')
    }
    void save().catch((reason) => setStatus(errorText(reason)))
  }
  const groups = [...MARKET_PRESETS, { group: 'Tamaños genéricos', presets: BUILTIN_PRESETS }, { group: 'Mis medidas', presets: workspace.presets }]
  const presets = groups.flatMap((g) => g.presets)

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-3 py-2">
        <div role="group" aria-label={tr("Elegir dispositivo")} className="flex flex-wrap gap-1 rounded-lg bg-chrome p-1">
          {workspace.devices.map((device) => {
            const Icon = ICONS[kindOf(device)]
            return (
              // Like a browser tab: pick it, or close it with its cross.
              <div
                key={device.id}
                className="flex items-center rounded-md pr-1 hover:bg-line has-aria-pressed:bg-surface has-[[aria-pressed=true]]:text-accent has-[[aria-pressed=true]]:shadow-sm"
                onAuxClick={(e) => e.button === 1 && remove(device.id)}
              >
                <button
                  type="button"
                  aria-pressed={focused?.id === device.id}
                  onClick={() => {
                    onSelect(device.id)
                    change((w) => ({ ...w, compare: false, focusedId: device.id }))
                  }}
                  className="flex items-center gap-1.5 py-1 pr-1.5 pl-2.5"
                >
                  <Icon size={15} /> {device.name}
                </button>
                <button type="button" aria-label={tr('Quitar {name}', { name: device.name })} className="grid size-5 place-items-center rounded hover:bg-line" onClick={() => remove(device.id)}>
                  <X size={12} />
                </button>
              </div>
            )
          })}
          <button type="button" aria-pressed={workspace.compare} onClick={() => change((w) => ({ ...w, compare: true }))} className="rounded-md px-2.5 py-1 hover:bg-line aria-pressed:bg-surface aria-pressed:text-accent aria-pressed:shadow-sm">
            {tr("Comparar todos")}
          </button>
        </div>
        <select
          aria-label={tr("Añadir dispositivo")}
          value=""
          onChange={(e) => add(presets[Number(e.target.value)]!)}
          className="h-7 rounded-md border border-line bg-chrome px-2"
        >
          <option value="" disabled>
            {tr("Añadir dispositivo…")}
          </option>
          {groups.map(
            (g) =>
              g.presets.length > 0 && (
                <optgroup key={g.group} label={tr(g.group)}>
                  {g.presets.map((p) => (
                    <option key={presets.indexOf(p)} value={presets.indexOf(p)}>
                      {tr(p.name)} · {p.width}×{p.height} @{p.dpr}x
                    </option>
                  ))}
                </optgroup>
              )
          )}
        </select>
        <label className="flex items-center gap-1">
          <input type="checkbox" checked={workspace.safeAreas} onChange={(e) => change((w) => ({ ...w, safeAreas: e.target.checked }))} />
          {tr("Isla y zonas seguras")}
        </label>
        {selected && url !== 'about:blank' && (
          <div className="flex items-center gap-1">
            <button type="button" className="flex items-center gap-1.5 rounded-md border border-line px-2 py-0.5 hover:bg-line" title={tr('Imagen de {name} con su marco', { name: selected.name })} onClick={() => shoot(selected)}>
              <Camera size={14} /> {tr('Foto con marco')}
            </button>
            <span role="status" className="text-muted">{status}</span>
          </div>
        )}
        <fieldset className={`items-center gap-3 ${workspace.compare ? 'flex' : 'hidden'}`}>
          <legend className="sr-only">{tr("Sincronizar")}</legend>
          <span className="text-muted">{tr("Sincronizar")}</span>
          {(['navigation', 'scroll', 'input'] as const).map((key) => (
            <label key={key} className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={workspace.sync[key]}
                onChange={(e) => change((w) => ({ ...w, sync: { ...w.sync, [key]: e.target.checked } }))}
              />
              {{ navigation: 'navegación', scroll: 'scroll', input: 'clics y formularios' }[key]}
            </label>
          ))}
        </fieldset>
        <label className="ml-auto flex items-center gap-2">
          <span className="text-muted">Zoom {Math.round(zoom * 100)}%</span>
          <input type="range" aria-label={tr("Zoom")} min={0.1} max={2} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} />
        </label>
        <button type="button" className="rounded-md border border-line px-2 py-0.5 hover:bg-line" title={tr("Ctrl + 0")} onClick={fitAll}>
          {tr("Ajustar")}
        </button>
      </div>

      <div className="flex min-h-0 flex-1">
        <div
          ref={canvas}
          aria-label={tr("Lienzo de dispositivos")}
          className="relative min-w-0 flex-1 cursor-grab overflow-hidden bg-chrome"
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget || focused) return
            drag(e, (dx, dy) => change((w) => ({ ...w, pan: { x: workspace.pan.x + dx, y: workspace.pan.y + dy } })))
          }}
          onWheel={(e) => {
            if (e.ctrlKey) setZoom(zoom * (e.deltaY > 0 ? 0.9 : 1.1))
            else if (focused) setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }))
            else change((w) => ({ ...w, pan: { x: w.pan.x - e.deltaX, y: w.pan.y - e.deltaY } }))
          }}
        >
          {url === 'about:blank' && <p className="p-6 text-muted">{tr("Escribe una dirección arriba para verla en los dispositivos.")}</p>}
          {url !== 'about:blank' &&
            workspace.devices.map((device) => (
              <Frame
                key={device.id}
                device={device}
                url={url}
                zoom={zoom}
                position={focused ? pan : { x: pan.x + device.x * zoom, y: pan.y + device.y * zoom }}
                hidden={!!focused && focused !== device}
                focused={focused === device}
                safeAreas={workspace.safeAreas}
                selected={selected === device}
                onSelect={() => onSelect(device.id)}
                change={change}
              />
            ))}
        </div>
        {selected && showSettings && <Inspector key={selected.id} device={selected} change={change} />}
      </div>
    </div>
  )
}

interface FrameProps {
  device: Device
  url: string
  zoom: number
  position: { x: number; y: number }
  hidden: boolean
  focused: boolean
  selected: boolean
  safeAreas: boolean
  onSelect: () => void
  change: Change
}

function Frame({ device, url, zoom, position, hidden, focused, selected, safeAreas, onSelect, change }: FrameProps) {
  const kind = kindOf(device)
  const bezel = BEZEL[kind]
  const inset = safeArea(device)
  const page = safeAreas && kind !== 'screen' ? inset : { top: 0, right: 0, bottom: 0, left: 0 }
  const landscape = device.width > device.height
  const view = useRef<Electron.WebviewTag>(null)
  // Only the first URL: later navigation is driven by the main process.
  const [src] = useState(url)

  useEffect(() => {
    const element = view.current!
    const attach = () => window.browser.attachDevice(device.id, element.getWebContentsId())
    // Fires on every navigation; the main process ignores repeat attaches.
    element.addEventListener('dom-ready', attach)
    return () => {
      element.removeEventListener('dom-ready', attach)
    }
  }, [device.id])

  const move = (e: ReactPointerEvent) => {
    onSelect()
    if (focused || (e.target as Element).closest('button')) return
    drag(e, (dx, dy) => patchDevice(change, device.id, (d) => ({ ...d, x: device.x + dx / zoom, y: device.y + dy / zoom })))
  }
  const resize = (e: ReactPointerEvent) =>
    drag(e, (dx, dy) =>
      patchDevice(change, device.id, (d) => ({
        ...d,
        width: Math.round(clamp(device.width + dx / zoom, 200, 4000, device.width)),
        height: Math.round(clamp(device.height + dy / zoom, 200, 4000, device.height))
      }))
    )

  return (
    <section aria-label={device.name} className={`absolute ${hidden ? 'invisible' : ''}`} style={{ left: position.x, top: position.y }}>
      <header
        onPointerDown={move}
        className={`absolute bottom-full mb-1 flex h-7 cursor-move items-center gap-1 rounded-md px-2 ${selected ? 'bg-surface' : 'text-muted'}`}
        style={{ width: Math.max(150, (device.width + bezel * 2) * zoom) }}
      >
        <span className="min-w-0 flex-1 truncate">
          {device.name} <span className="text-muted">{device.width}×{device.height}</span>
        </span>
        {!focused && (
          // Only while comparing: going back to all devices is the "Compare all" button.
          <button
            type="button"
            aria-label={tr('Enfocar {name}', { name: device.name })}
            title={tr("Ver solo este dispositivo")}
            className="grid size-5 place-items-center rounded hover:bg-line"
            onClick={() => change((w) => ({ ...w, compare: false, focusedId: device.id }))}
          >
            <Maximize2 size={12} />
          </button>
        )}
      </header>
      <div style={{ width: (device.width + bezel * 2) * zoom, height: (device.height + bezel * 2) * zoom }}>
        <div
          data-kind={kind}
          className="relative w-max origin-top-left bg-neutral-900 shadow-2xl ring-1 ring-neutral-600"
          style={{ padding: bezel, transform: `scale(${zoom})`, borderRadius: OUTER_RADIUS[kind] }}
        >
          <div className="relative overflow-hidden bg-white" style={{ width: device.width, height: device.height, borderRadius: INNER_RADIUS[kind] }}>
            {/* Like a mobile browser, the page stays between the island/status bar and the home indicator. */}
            <div className="absolute" style={{ top: page.top, right: page.right, bottom: page.bottom, left: page.left }}>
              <webview ref={view} src={src} style={{ width: '100%', height: '100%' }} />
            </div>
            {safeAreas && kind !== 'screen' && (
              // Drawn over the page to show what hardware and system bars would cover.
              <div aria-hidden className="pointer-events-none absolute inset-0">
                {(
                  [
                    ['top', { top: 0, left: 0, right: 0, height: inset.top }],
                    ['bottom', { bottom: 0, left: 0, right: 0, height: inset.bottom }],
                    ['left', { top: 0, bottom: 0, left: 0, width: inset.left }],
                    ['right', { top: 0, bottom: 0, right: 0, width: inset.right }]
                  ] as const
                ).map(([side, style]) => inset[side] > 0 && <div key={side} className="absolute bg-accent2/10 outline-1 outline-accent2/70 outline-dashed" style={style} />)}
                {kind === 'phone' && <CutoutShape type={device.cutout ?? 'island'} landscape={landscape} />}
                {inset.bottom > 0 && <div className="absolute bottom-2 left-1/2 h-1.5 w-36 -translate-x-1/2 rounded-full bg-black/60" />}
              </div>
            )}
          </div>
          {kind === 'tablet' && <div aria-hidden className="absolute left-1/2 size-2 -translate-x-1/2 rounded-full bg-neutral-600" style={{ top: bezel / 2 - 4 }} />}
        </div>
      </div>
      {!focused && (
        <div role="separator" aria-label={tr('Redimensionar {name}', { name: device.name })} onPointerDown={resize} className="absolute -right-2 -bottom-2 size-4 cursor-nwse-resize rounded-sm border-r-2 border-b-2 border-accent" />
      )}
    </section>
  )
}

function CutoutShape({ type, landscape }: { type: Cutout; landscape: boolean }) {
  if (type === 'none') return null
  const [length, thickness, gap, radius] = SHAPES[type]
  const style = landscape
    ? { left: gap, top: '50%', width: thickness, height: length, marginTop: -length / 2 }
    : { top: gap, left: '50%', width: length, height: thickness, marginLeft: -length / 2 }
  return <div data-island={type} className="absolute bg-black" style={{ ...style, borderRadius: radius }} />
}

function Inspector({ device, change }: { device: Device; change: Change }) {
  const set = (patch: Partial<Device>) => patchDevice(change, device.id, (d) => ({ ...d, ...patch }))
  const field = 'h-7 w-full min-w-0 rounded-md border border-line bg-chrome px-2'

  // Commit on Enter or blur so half-typed numbers are not clamped away.
  const number = (label: string, key: 'width' | 'height' | 'dpr', min: number, max: number) => (
    <label className="grid gap-1">
      {label}
      <input
        key={device[key]}
        type="number"
        step={key === 'dpr' ? 0.25 : 1}
        defaultValue={device[key]}
        className={field}
        onBlur={(e) => set({ [key]: clamp(e.target.valueAsNumber, min, max, device[key]) })}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  )

  return (
    <aside aria-label={tr("Ajustes del dispositivo")} className="grid w-56 shrink-0 content-start gap-3 overflow-auto border-l border-line p-3">
      <label className="grid gap-1">
        {tr("Nombre")}
        <input value={device.name} onChange={(e) => set({ name: e.target.value })} className={field} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {number(tr('Ancho'), 'width', 200, 4000)}
        {number(tr('Alto'), 'height', 200, 4000)}
      </div>
      {number(tr('Densidad de píxel'), 'dpr', 0.5, 4)}
      <button type="button" className="flex items-center justify-center gap-2 rounded-md border border-line py-1 hover:bg-line" onClick={() => patchDevice(change, device.id, rotate)}>
        <RotateCw size={13} /> {tr('Girar')}
      </button>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={device.mobile} onChange={(e) => set({ mobile: e.target.checked })} />
        {tr("Vista móvil y táctil")}
      </label>
      <label className="grid gap-1">
        {tr("Esquema de color")}
        <select value={device.scheme} onChange={(e) => set({ scheme: e.target.value as Device['scheme'] })} className={field}>
          <option value="system">{tr("El de la app")}</option>
          <option value="light">{tr("Claro")}</option>
          <option value="dark">{tr("Oscuro")}</option>
        </select>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={device.reducedMotion} onChange={(e) => set({ reducedMotion: e.target.checked })} />
        {tr("Movimiento reducido")}
      </label>
      <label className="grid gap-1">
        {tr("Red")}
        <select value={device.network} onChange={(e) => set({ network: e.target.value as Device['network'] })} className={field}>
          <option value="online">{tr("Sin límite")}</option>
          <option value="slow">{tr("Lenta (tipo 3G)")}</option>
          <option value="offline">{tr("Sin conexión")}</option>
        </select>
      </label>
      <button
        type="button"
        className="rounded-md border border-line py-1 hover:bg-line"
        onClick={() => {
          const { name, width, height, dpr, mobile, cutout } = device
          change((w) => ({ ...w, presets: [...w.presets.filter((p) => p.name !== name), { name, width, height, dpr, mobile, cutout }] }))
        }}
      >
        {tr("Guardar medida")}
      </button>
      <p className="text-muted">{tr("La emulación usa Chromium: no reproduce Safari ni el hardware del dispositivo.")}</p>
    </aside>
  )
}
