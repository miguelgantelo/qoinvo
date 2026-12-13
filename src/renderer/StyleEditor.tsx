import { useEffect, useState, type ReactNode } from 'react'
import { apply, current, redo, toCss, undo, type Change, type History } from '../shared/edits'
import type { Details, InspectRequest } from '../shared/inspect'
import { errorText, services, type Preview, type SheetSource } from '../shared/services'
import { tr } from '../shared/i18n'

const inspect = <T = void,>(request: InspectRequest) => window.browser.inspect<T>(request)

type Control =
  | { property: string; kind: 'text' | 'color' }
  | { property: string; kind: 'range'; max: number; unit: string; step: number }
  | { property: string; kind: 'select'; options: string[] }

const text = (property: string): Control => ({ property, kind: 'text' })
const color = (property: string): Control => ({ property, kind: 'color' })
const range = (property: string, max: number, unit = 'px', step = 1): Control => ({ property, kind: 'range', max, unit, step })
const select = (property: string, options: string): Control => ({ property, kind: 'select', options: options.split(' ') })

const GROUPS: [string, Control[]][] = [
  ['Tamaño', [range('width', 1600), range('height', 1200)]],
  ['Color y fondo', [color('color'), color('background-color'), text('background-image')]],
  ['Borde',[range('border-width', 40), select('border-style', 'none solid dashed dotted double'), color('border-color'), range('border-radius', 100)]],
  ['Tipografía',[text('font-family'), range('font-size', 96), select('font-weight', '100 200 300 400 500 600 700 800 900'), text('line-height'), select('text-align', 'start left center right justify')]],
  ['Disposición',[select('display', 'block inline inline-block flex inline-flex grid inline-grid none')]],
  ['Flexbox', [select('flex-direction', 'row row-reverse column column-reverse'), select('flex-wrap', 'nowrap wrap wrap-reverse'), select('justify-content', 'normal flex-start center flex-end space-between space-around space-evenly'), select('align-items', 'normal stretch flex-start center flex-end baseline'), range('gap', 100), text('flex')]],
  ['Grid', [text('grid-template-columns'), text('grid-template-rows'), text('grid-column'), text('grid-row')]],
  ['Posición',[select('position', 'static relative absolute fixed sticky'), text('top'), text('right'), text('bottom'), text('left'), text('z-index')]],
  ['Efectos',[range('opacity', 1, '', 0.01), text('transform'), text('box-shadow')]]
]

const hex = (rgb: string): string => {
  const parts = rgb.match(/[\d.]+/g)?.slice(0, 3)
  return parts?.length === 3 ? `#${parts.map((n) => Math.round(Number(n)).toString(16).padStart(2, '0')).join('')}` : '#000000'
}

const clean = (declarations: [string, string][]): [string, string][] => declarations.map(([p, v]) => [p, v.replace(/ !important$/, '')])

const field = 'h-6 min-w-0 rounded border border-line bg-chrome px-1'
const action = 'rounded-md border border-line px-2 py-0.5 hover:bg-line disabled:opacity-40'

interface Props {
  id: number
  details: Details
  history: History
  onHistory: (update: (history: History) => History) => void
  /** Re-reads the element's styles after a change. */
  reload: () => void
}

export function StyleEditor({ id, details, history, onHistory, reload }: Props) {
  const [message, setMessage] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [target, setTarget] = useState(0)
  const [classes, setClasses] = useState('')
  useEffect(() => {
    void inspect<string>({ type: 'classes', id }).then(setClasses, () => {})
  }, [id, details])
  const computed = new Map(details.computed)
  const changes = current(history, id)
  const rules = details.rules.filter((r) => r.sheet && !r.inherited)

  const style = (change: Change) => inspect<string>({ type: 'style', id: change.node, property: change.property, value: change.value })

  const run = (work: () => Promise<unknown>) => {
    setMessage('')
    void work().catch((reason) => setMessage(errorText(reason)))
  }

  /** coalesce merges the steps of one slider drag into a single undo entry. */
  const set = (property: string, value: string, coalesce = false) =>
    run(async () => {
      const after = value ? `${value} !important` : ''
      const before = await style({ node: id, property, value: after })
      onHistory((h) => {
        const last = h.done.at(-1)
        if (!coalesce || last?.node !== id || last.property !== property) return apply(h, { node: id, property, before, after })
        return apply({ ...h, done: h.done.slice(0, -1) }, { ...last, after })
      })
      reload()
    })

  const step = (move: typeof undo) =>
    run(async () => {
      const [next, change] = move(history)
      if (!change) return
      await style(change)
      onHistory(() => next)
      reload()
    })

  /** Restores the original inline value of the given properties of this element. */
  const reset = async (properties: string[]) => {
    for (const property of properties) {
      const original = history.done.find((e) => e.node === id && e.property === property)?.before ?? ''
      await style({ node: id, property, value: original })
    }
    onHistory((h) => ({ done: h.done.filter((e) => e.node !== id || !properties.includes(e.property)), undone: [] }))
    reload()
  }

  const css = async () => toCss(await inspect<string>({ type: 'selector', id }), clean(changes))

  const copy = (kind: 'css' | 'html') =>
    run(async () => {
      await services.copyText(kind === 'css' ? await css() : await inspect<string>({ type: 'html', id }))
      setMessage(tr('{what} copiado', { what: kind.toUpperCase() }))
    })

  const save = () =>
    run(async () => {
      const rule = rules[target] ?? rules[0]!
      const source = await inspect<SheetSource>({ type: 'source', sheet: rule.sheet! })
      setPreview(await services.previewCssEdit(source, { selector: rule.selector, media: rule.media, changes: clean(changes) }))
    })

  const write = () =>
    run(async () => {
      await services.applyEdit(preview!)
      setPreview(null)
      await reset(changes.map(([p]) => p))
      setMessage(tr('Guardado en {file}. Recarga si el servidor de desarrollo no lo hace.', { file: preview!.file }))
    })

  const input = (property: string, className: string, label?: string) => {
    const value = computed.get(property) ?? ''
    const commit = (next: string) => next.trim() !== value && set(property, next.trim())
    return (
      <input
        id={label ? undefined : `css-${property}`}
        aria-label={label}
        key={value}
        defaultValue={value}
        onKeyDown={(e) => e.key === 'Enter' && commit(e.currentTarget.value)}
        onBlur={(e) => commit(e.target.value)}
        className={className}
      />
    )
  }

  const control = (c: Control) => {
    const value = computed.get(c.property) ?? ''
    const changed = changes.some(([p]) => p === c.property)
    return (
      <div key={c.property} className="grid grid-cols-[7.5rem_1fr_1.25rem] items-center gap-1">
        <label htmlFor={`css-${c.property}`} className={`truncate ${changed ? 'text-accent' : 'text-muted'}`}>
          {c.property}
        </label>
        <div className="flex min-w-0 gap-1">
          {c.kind === 'range' && (
            <input type="range" aria-label={`${c.property} deslizador`} min={0} max={c.max} step={c.step} defaultValue={parseFloat(value) || 0} onChange={(e) => set(c.property, `${e.target.value}${c.unit}`, true)} className="min-w-0 flex-1" />
          )}
          {c.kind === 'color' && <input type="color" aria-label={`${c.property} selector de color`} value={hex(value)} onChange={(e) => set(c.property, e.target.value, true)} className="h-6 w-8 shrink-0" />}
          {c.kind === 'select' ? (
            <select id={`css-${c.property}`} value={value} onChange={(e) => set(c.property, e.target.value)} className={`${field} flex-1`}>
              {!c.options.includes(value) && <option>{value}</option>}
              {c.options.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          ) : (
            input(c.property, `${field} ${c.kind === 'range' ? 'w-16' : 'flex-1'}`)
          )}
        </div>
        {changed && (
          <button type="button" aria-label={`Restablecer ${c.property}`} title={tr("Restablecer propiedad")} onClick={() => run(() => reset([c.property]))}>
            ↺
          </button>
        )}
      </div>
    )
  }

  const box = (property: 'margin' | 'padding', children: ReactNode) => {
    const side = (name: string) => input(`${property}-${name}`, 'h-5 w-12 justify-self-center rounded border border-line bg-surface text-center', `${property}-${name}`)
    return (
      <div className="grid gap-1 rounded border border-dashed border-line bg-chrome p-1">
        <span className="text-muted">{property}</span>
        {side('top')}
        <div className="flex items-center gap-1">
          {side('left')}
          <div className="min-w-0 flex-1">{children}</div>
          {side('right')}
        </div>
        {side('bottom')}
      </div>
    )
  }

  const button = (label: string, onClick: () => void, disabled = false) => (
    <button type="button" className={action} disabled={disabled} onClick={onClick}>
      {label}
    </button>
  )

  return (
    <div className="grid gap-3 px-3 pb-4 text-xs">
      <p className="text-muted">{tr("Los cambios son temporales (se pierden al recargar) hasta guardarlos en el código.")}</p>
      <label className="grid gap-1">
        {tr("Clases (p. ej. de Tailwind; solo en vivo, no se guardan)")}
        <input
          value={classes}
          spellCheck={false}
          onChange={(e) => setClasses(e.target.value)}
          onBlur={() => run(async () => void (await inspect<string>({ type: 'classes', id, value: classes })))}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          className={`${field} font-mono`}
        />
      </label>
      <div className="flex flex-wrap gap-1">
        {button(tr('Deshacer'), () => step(undo), !history.done.length)}
        {button(tr('Rehacer'), () => step(redo), !history.undone.length)}
        {button(tr('Restablecer elemento'), () => run(() => reset(changes.map(([p]) => p))), !changes.length)}
        {button(tr('Copiar CSS'), () => copy('css'), !changes.length)}
        {button(tr('Copiar HTML'), () => copy('html'))}
        {button(tr('Exportar…'),() => run(async () => services.saveFile('changes.css', await css(), false)), !changes.length)}
      </div>
      {changes.length > 0 &&
        (rules.length ? (
          <div className="flex gap-1">
            <select aria-label={tr("Regla a actualizar")} value={target} onChange={(e) => setTarget(Number(e.target.value))} className={`${field} flex-1`}>
              {rules.map((r, i) => (
                <option key={i} value={i}>
                  {r.selector} — {r.source}
                </option>
              ))}
            </select>
            {button(tr('Guardar en el código…'), save)}
          </div>
        ) : (
          <p className="text-muted">{tr("Ninguna regla de hoja de estilos apunta a este elemento: usa Copiar CSS.")}</p>
        ))}
      {preview && (
        <div role="group" aria-label={tr("Vista previa del cambio")} className="grid gap-1 rounded border border-line p-2">
          <strong>{preview.file}</strong>
          <pre className="overflow-auto font-mono">{preview.diff}</pre>
          <div className="flex gap-1">
            {button(tr('Aplicar al archivo'), write)}
            {button(tr('Cancelar'), () => setPreview(null))}
          </div>
        </div>
      )}
      {message && <p role="status">{message}</p>}
      {box('margin', box('padding', <div className="rounded bg-surface py-2 text-center text-muted">{tr("contenido")}</div>))}
      {GROUPS.map(([title, controls]) => (
        <details key={title} open={title === 'Tamaño' || title === 'Color y fondo'}>
          <summary className="cursor-pointer font-medium">{tr(title)}</summary>
          <div className="grid gap-1 pt-1">{controls.map(control)}</div>
        </details>
      ))}
    </div>
  )
}
