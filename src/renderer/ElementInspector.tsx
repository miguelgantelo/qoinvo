import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { EMPTY, type History } from '../shared/edits'
import type { Selection } from './AIPanel'
import { StyleEditor } from './StyleEditor'
import { ChevronDown, ChevronRight, RefreshCw, SquareMousePointer, X } from 'lucide-react'
import { pathTo, type Details, type InspectRequest, type Overlay, type TreeNode } from '../shared/inspect'
import { tr } from '../shared/i18n'

const inspect = <T = void,>(request: InspectRequest) => window.browser.inspect<T>(request)

const WIDTH_KEY = 'inspector-width'

interface Props {
  deviceId: string | null
  onClose: () => void
  onSelection: (selection: Selection | null) => void
}

export function ElementInspector({ deviceId, onClose, onSelection }: Props) {
  const [history, setHistory] = useState<History>(EMPTY)
  const [tree, setTree] = useState<TreeNode[]>([])
  const [selected, setSelected] = useState<number | null>(null)
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set())
  const [details, setDetails] = useState<Details | null>(null)
  const [picking, setPicking] = useState(false)
  const [error, setError] = useState('')
  const [width, setWidth] = useState(() => Number(localStorage.getItem(WIDTH_KEY)) || 360)
  const treeRef = useRef<TreeNode[]>([])

  const loadTree = useCallback(async () => {
    const next = await inspect<TreeNode[]>({ type: 'tree' })
    treeRef.current = next
    setTree(next)
    // Show <html> and <body> opened.
    const html = next[0]
    const open = html ? [html.id, ...html.children.filter((c) => c.tag === 'body').map((c) => c.id)] : []
    setExpanded((old) => new Set([...old, ...open]))
    return next
  }, [])

  const select = useCallback(async (id: number) => {
    setSelected(id)
    try {
      setDetails(await inspect<Details>({ type: 'details', id }))
      onSelection({ selector: await inspect<string>({ type: 'selector', id }), html: await inspect<string>({ type: 'html', id }) })
    } catch {
      // The node disappeared from the page since the tree was read.
      setDetails(null)
    }
  }, [onSelection])

  const connect = useCallback(async () => {
    setError('')
    try {
      if (!(await inspect<boolean>({ type: 'open', deviceId }))) return setError(tr('La página aún no está lista. Actualiza para reintentar.'))
      await loadTree()
      // As in Chrome: the next click on the page selects that element.
      await inspect({ type: 'pick', on: true })
      setPicking(true)
    } catch (reason) {
      setError(tr('No se puede inspeccionar esta página:{reason}', { reason: String(reason) }))
    }
  }, [deviceId, loadTree])

  useEffect(() => {
    const unsubscribe = window.browser.onInspect((event) => {
      if (event.type === 'changed') {
        setSelected(null)
        setDetails(null)
        setHistory(EMPTY)
        onSelection(null)
        void loadTree().catch(() => {})
        return
      }
      if (event.type === 'mutated') {
        void loadTree().then((next) => {
          setSelected((old) => {
            if (old !== null && !pathTo(next, old)) {
              setDetails(null)
              return null
            }
            return old
          })
        }, () => {})
        return
      }
      // Stays on, so the next element is one click away.
      void inspect({ type: 'pick', on: true })
      void (async () => {
        // The picked element may be newer than the tree on screen.
        const path = pathTo(treeRef.current, event.id) ?? pathTo(await loadTree(), event.id)
        if (path) setExpanded((old) => new Set([...old, ...path.slice(0, -1)]))
        await select(event.id)
      })()
    })
    void connect()
    return () => {
      unsubscribe()
      void inspect({ type: 'close' })
    }
  }, [connect, loadTree, select, onSelection])

  const togglePick = () => {
    setPicking(!picking)
    void inspect({ type: 'pick', on: !picking })
  }
  const toggle = (id: number) =>
    setExpanded((old) => new Set(old.has(id) ? [...old].filter((x) => x !== id) : [...old, id]))

  const resize = (event: React.PointerEvent<HTMLDivElement>) => {
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const move = (e: PointerEvent) => {
      const next = Math.min(700, Math.max(260, innerWidth - e.clientX))
      setWidth(next)
      localStorage.setItem(WIDTH_KEY, String(next))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true })
  }

  const button = 'grid size-7 place-items-center rounded-md hover:bg-line aria-pressed:bg-line aria-pressed:text-accent'

  return (
    <aside aria-label={tr("Inspector de elementos")} className="relative flex shrink-0 flex-col border-l border-line bg-surface" style={{ width }}>
      <div role="separator" aria-label={tr("Redimensionar inspector")} onPointerDown={resize} className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize hover:bg-accent" />
      <div className="flex items-center gap-1 border-b border-line bg-chrome px-2 py-1.5">
        <button
          type="button"
          className="flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1 hover:bg-line aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-white"
          aria-label={tr("Elegir elemento en la página")}
          aria-pressed={picking}
          onClick={togglePick}
        >
          <SquareMousePointer size={15} /> {picking ? tr('Seleccionando') : tr('Seleccionar')}
        </button>
        <span className="min-w-0 flex-1" />
        <button type="button" className={button} aria-label={tr("Actualizar árbol")} title={tr("Actualizar árbol")} onClick={() => void connect()}>
          <RefreshCw size={14} />
        </button>
        <button type="button" className={button} aria-label={tr("Cerrar inspector")} onClick={onClose}>
          <X size={15} />
        </button>
      </div>
      <p className="border-b border-line px-3 py-1.5 text-muted">
        {picking ? 'Haz clic en un elemento de la página. Pulsa “Seleccionando” para volver a usarla.' : 'Pulsa “Seleccionar” o elige un elemento abajo.'}
      </p>
      {error && (
        <p role="alert" className="p-3">
          {error}
        </p>
      )}
      <div
        role="tree"
        aria-label={tr("Árbol DOM")}
        className="h-1/4 min-h-24 shrink-0 resize-y overflow-auto border-b border-line py-1 font-mono text-xs"
        onMouseLeave={() => void inspect({ type: 'highlight', id: null }).catch(() => {})}
      >
        {tree.map((node) => (
          <Node key={node.id} node={node} depth={0} selected={selected} expanded={expanded} onToggle={toggle} onSelect={select} />
        ))}
      </div>
      {selected !== null && <Breadcrumb tree={tree} id={selected} onSelect={select} />}
      {details && selected !== null ? (
        <ElementDetails
          key={selected}
          id={selected}
          details={details}
          editor={<StyleEditor id={selected} details={details} history={history} onHistory={setHistory} reload={() => void inspect<Details>({ type: 'details', id: selected }).then(setDetails)} />}
        />
      ) : (
        <p className="p-3 text-muted">{tr("Elige un elemento en el árbol o en la página.")}</p>
      )}
    </aside>
  )
}

/** "div#box.card": how people name elements. */
function shortName({ tag, attributes }: TreeNode): string {
  const attribute = new Map(attributes)
  const id = attribute.get('id')
  const classes = attribute.get('class')?.trim().split(/\s+/).slice(0, 2) ?? []
  return tag ? `${tag}${id ? `#${id}` : ''}${classes.map((c) => `.${c}`).join('')}` : 'text'
}

function Breadcrumb({ tree, id, onSelect }: { tree: TreeNode[]; id: number; onSelect: (id: number) => void }) {
  let level = tree
  const trail = (pathTo(tree, id) ?? []).map((step) => {
    const node = level.find((n) => n.id === step)!
    level = node.children
    return node
  })
  return (
    <nav aria-label={tr("Elemento seleccionado")} className="flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-line px-2 py-1 font-mono text-xs">
      {trail.map((node) => (
        <button
          key={node.id}
          type="button"
          aria-current={node.id === id}
          onClick={() => onSelect(node.id)}
          className="shrink-0 rounded px-1.5 py-0.5 hover:bg-line aria-[current=true]:bg-accent aria-[current=true]:text-white"
        >
          {shortName(node)}
        </button>
      ))}
    </nav>
  )
}

interface NodeProps {
  node: TreeNode
  depth: number
  selected: number | null
  expanded: ReadonlySet<number>
  onToggle: (id: number) => void
  onSelect: (id: number) => void
}

function Node(props: NodeProps) {
  const { node, depth, selected, expanded, onToggle, onSelect } = props
  const open = expanded.has(node.id)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (selected === node.id) row.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, node.id])

  return (
    <div role="treeitem" aria-selected={selected === node.id} aria-expanded={node.children.length ? open : undefined}>
      <div
        ref={row}
        className={`flex items-center py-0.5 whitespace-nowrap ${selected === node.id ? 'bg-accent/15 shadow-[inset_3px_0_0_var(--color-accent)]' : 'hover:bg-chrome'}`}
        style={{ paddingLeft: depth * 12 + 4 }}
        onMouseEnter={() => void inspect({ type: 'highlight', id: node.id }).catch(() => {})}
      >
        {node.children.length ? (
          <button type="button" aria-label={open ? 'Contraer' : 'Expandir'} onClick={() => onToggle(node.id)} className="grid size-4 place-items-center">
            {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
          </button>
        ) : (
          <span className="size-4" />
        )}
        <button type="button" onClick={() => onSelect(node.id)} className="pr-2 text-left">
          {node.tag ? <Tag node={node} /> : <span className="text-muted">"{node.text}"</span>}
        </button>
      </div>
      {open && node.children.map((child) => <Node {...props} key={child.id} node={child} depth={depth + 1} />)}
    </div>
  )
}

function Tag({ node }: { node: TreeNode }) {
  return (
    <>
      <span className="text-accent">{`<${node.tag}`}</span>
      {node.attributes.map(([name, value]) => (
        <span key={name} className="text-muted">
          {' '}
          {name}="<span className="text-text">{value.length > 60 ? `${value.slice(0, 60)}…` : value}</span>"
        </span>
      ))}
      <span className="text-accent">{'>'}</span>
    </>
  )
}

function ElementDetails({ id, details, editor }: { id: number; details: Details; editor: ReactNode }) {
  // Remembered, so picking another element does not throw you out of Edit.
  const [view, setViewState] = useState(() => (localStorage.getItem('inspector-view') ?? 'rules') as 'rules' | 'computed' | 'edit')
  const setView = (next: typeof view) => {
    localStorage.setItem('inspector-view', next)
    setViewState(next)
  }
  const [filter, setFilter] = useState('')
  const [overlay, setOverlay] = useState(false)
  const computed = new Map(details.computed)
  const value = (name: string) => computed.get(name) ?? ''
  const display = value('display')
  const kind: Overlay | null = display.endsWith('flex') ? 'flex' : display.endsWith('grid') ? 'grid' : null
  const sides = (property: string, suffix = '') =>
    ['top', 'right', 'bottom', 'left'].map((side) => parseFloat(value(`${property}-${side}${suffix}`)) || 0)
  const matches = (text: string) => text.toLowerCase().includes(filter.toLowerCase())

  // Nested boxes, each with its four values on its edges.
  const layer = (name: string, color: string, [top, right, bottom, left]: number[], inner: ReactNode) => (
    <div data-box={name} data-values={`${top} ${right} ${bottom} ${left}`} className={`grid justify-items-center rounded-md border border-dashed border-line px-1 ${color}`}>
      <span className="justify-self-start text-[10px] text-muted">{name}</span>
      <span>{top}</span>
      <div className="flex w-full items-center gap-1">
        <span className="w-6 shrink-0 text-center">{left}</span>
        <div className="min-w-0 flex-1">{inner}</div>
        <span className="w-6 shrink-0 text-center">{right}</span>
      </div>
      <span>{bottom}</span>
    </div>
  )

  // details.box is the border box; the centre of the diagram is what is left inside.
  const inner = (outer: number, a: number, b: number) =>
    Math.max(0, Math.round((outer - sides('padding')[a]! - sides('padding')[b]! - sides('border', '-width')[a]! - sides('border', '-width')[b]!) * 100) / 100)

  return (
    <div className="min-h-0 flex-1 overflow-auto select-text">
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-line bg-surface px-3 py-2">
        {(['rules', 'computed', 'edit'] as const).map((name) => (
          <button key={name} type="button" aria-label={tr({ rules: 'Estilos', computed: 'Calculados', edit: 'Editar' }[name])} aria-pressed={view === name} onClick={() => setView(name)} className="rounded-lg px-2.5 py-1 hover:bg-line aria-pressed:bg-accent aria-pressed:text-white">
            {tr({ rules: 'Estilos', computed: 'Calculados', edit: 'Editar' }[name])}
          </button>
        ))}
        <input aria-label={tr("Filtrar propiedades")} placeholder={tr("Filtrar")} hidden={view === 'edit'} value={filter} onChange={(e) => setFilter(e.target.value)} className="ml-auto h-6 w-24 min-w-0 rounded border border-line bg-chrome px-2" />
      </div>
      {/* Only with the styles, so Edit and All values start at the top. */}
      <div aria-label={tr("Disposición")} role="group" hidden={view !== 'rules'} className="grid gap-2 border-b border-line p-3 text-xs [&[hidden]]:hidden">
        {layer(
          'margin',
          'bg-orange-500/10',
          sides('margin'),
          layer(
            'border',
            'bg-yellow-500/10',
            sides('border', '-width'),
            layer(
              'padding',
              'bg-green-500/10',
              sides('padding'),
              <div className="rounded bg-accent/20 py-2 text-center font-semibold">{details.box ? `${inner(details.box.width, 1, 3)} × ${inner(details.box.height, 0, 2)}` : 'no se muestra'}</div>
            )
          )
        )}
        <div className="flex flex-wrap gap-1">
          {[
            ['size', details.box ? `${details.box.width} × ${details.box.height}` : '—'],
            ['display', display],
            ['position', value('position')],
            ['z-index', value('z-index')],
            ['at', details.box ? `${Math.round(details.box.x)}, ${Math.round(details.box.y)}` : '—']
          ].map(([label, text]) => (
            <span key={label} className="rounded-full border border-line bg-chrome px-2 py-0.5">
              <span className="text-muted">{label}</span> {text}
            </span>
          ))}
        </div>
      </div>
      {kind && (
        <label className="flex items-center gap-2 border-b border-line px-3 py-2">
          <input
            type="checkbox"
            checked={overlay}
            onChange={(e) => {
              setOverlay(e.target.checked)
              void inspect({ type: 'overlay', id, kind, on: e.target.checked })
            }}
          />
          {tr('Mostrar guías')} {kind}
        </label>
      )}
      {view === 'edit' && editor}
      <div className="px-3 pb-4 font-mono text-xs" hidden={view === 'edit'}>
        {view === 'computed'
          ? details.computed
              .filter(([name, text]) => matches(`${name} ${text}`))
              .map(([name, text]) => (
                <div key={name}>
                  <span className="text-accent">{name}</span>: {text};
                </div>
              ))
          : details.rules.map((rule, index) => {
              const shown = rule.declarations.filter((d) => matches(`${d.name} ${d.value}`))
              if (!shown.length) return null
              return (
                <section key={index} aria-label={rule.selector} className="mb-2 rounded-lg border border-line bg-chrome p-2">
                  <div className="flex gap-2 text-muted">
                    <span className="line-clamp-2 min-w-0 flex-1 break-words" title={rule.selector}>
                      {rule.inherited && 'heredada · '}
                      {rule.media && `@media ${rule.media} · `}
                      <span className="text-text">{rule.selector}</span>
                      {rule.specificity && ` (${rule.specificity})`}
                    </span>
                    <span className="shrink-0">{rule.source}</span>
                  </div>
                  {shown.map((d, i) => (
                    <div key={i} data-status={d.status} title={d.status === 'active' ? undefined : d.status} className={`pl-3 ${d.status === 'active' ? '' : 'text-muted line-through'}`}>
                      <span className="text-accent">{d.name}</span>: {d.value}
                      {d.important && !d.value.includes('!important') && ' !important'};{d.status === 'invalid' && ' ⚠ invalid'}
                    </div>
                  ))}
                </section>
              )
            })}
      </div>
    </div>
  )
}
