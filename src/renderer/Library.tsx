import { useState } from 'react'
import { Pause, Play, Trash2, X } from 'lucide-react'
import type { Bookmark, Download } from '../shared/ipc'
import { services } from '../shared/services'
import { useEffect } from 'react'
import { tr } from '../shared/i18n'

export type LibraryView = 'history' | 'bookmarks' | 'downloads'
const TITLES: Record<LibraryView, string> = { history: 'Historial', bookmarks: 'Marcadores', downloads: 'Descargas' }
const STATES = { progressing: 'En curso', completed: 'Completada', cancelled: 'Cancelada', interrupted: 'Interrumpida' }

interface Props {
  view: LibraryView
  onView: (view: LibraryView) => void
  bookmarks: Bookmark[]
  downloads: Download[]
  onClose: () => void
}

/** History, bookmarks and downloads in one searchable side panel (Ctrl+H, Ctrl+Shift+O, Ctrl+J). */
export function Library({ view, onView, bookmarks, downloads, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [visits, setVisits] = useState<Bookmark[]>([])
  const run = window.browser.run
  useEffect(() => {
    if (view === 'history') void services.history().then(setVisits)
  }, [view])

  const match = (text: string): boolean => text.toLowerCase().includes(query.toLowerCase())
  const rows: { key: string; title: string; hint: string; open: string; remove: () => void; download?: Download }[] =
    view === 'history'
      ? visits.filter((v) => match(v.title + v.url)).map((v) => ({ key: v.url, title: v.title, hint: v.url, open: v.url, remove: () => { run({ type: 'removeHistory', url: v.url }); setVisits((all) => all.filter((x) => x.url !== v.url)) } }))
      : view === 'bookmarks'
        ? bookmarks.filter((b) => match(b.title + b.url)).map((b) => ({ key: b.url, title: b.title, hint: b.url, open: b.url, remove: () => run({ type: 'removeBookmark', url: b.url }) }))
        : downloads.filter((d) => match(d.name)).map((d) => ({ key: String(d.id), title: d.name, hint: d.paused ? `${tr('En pausa')} · ${d.percent}%` : d.state === 'progressing' ? `${d.percent}%` : tr(STATES[d.state]), download: d, open: '', remove: () => d.state === 'completed' && run({ type: 'showDownload', id: d.id }) }))

  return (
    <aside aria-label={tr("Biblioteca")} className="flex w-80 shrink-0 flex-col border-l border-line bg-surface">
      <div className="flex items-center gap-1 border-b border-line p-2">
        {(Object.keys(TITLES) as LibraryView[]).map((name) => (
          <button key={name} type="button" aria-pressed={view === name} onClick={() => onView(name)} className="rounded-md px-2 py-1 hover:bg-line aria-pressed:bg-accent/15 aria-pressed:text-accent">
            {tr(TITLES[name])}
          </button>
        ))}
        <button type="button" aria-label={tr("Cerrar biblioteca")} onClick={onClose} className="ml-auto grid size-7 place-items-center rounded-md hover:bg-line">
          <X size={14} />
        </button>
      </div>
      <input aria-label={tr("Filtrar")} placeholder={tr("Filtrar")} value={query} onChange={(e) => setQuery(e.target.value)} className="m-2 h-8 rounded-md border border-line bg-chrome px-2 select-text" />
      <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {rows.length === 0 && <li className="p-2 text-muted">{tr("Nada que mostrar.")}</li>}
        {rows.map((row) => (
          <li key={row.key} className="group flex items-center gap-1 rounded-md hover:bg-line">
            <button type="button" disabled={!row.open && view !== 'downloads'} title={row.hint} onClick={() => (row.open ? run({ type: 'navigate', input: row.open }) : row.remove())} className="min-w-0 flex-1 px-2 py-1 text-left">
              <span className="block truncate">{row.title}</span>
              <span className="block truncate text-muted">{row.hint}</span>
            </button>
            {row.download?.state === 'progressing' && (
              <>
                <button type="button" aria-label={row.download!.paused ? tr('Reanudar') : tr('Pausar')} title={row.download!.paused ? tr('Reanudar') : tr('Pausar')} onClick={() => run({ type: 'download', id: row.download!.id, action: row.download!.paused ? 'resume' : 'pause' })} className="grid size-6 place-items-center rounded hover:bg-surface">
                  {row.download!.paused ? <Play size={13} /> : <Pause size={13} />}
                </button>
                <button type="button" aria-label={tr('Cancelar')} title={tr('Cancelar')} onClick={() => run({ type: 'download', id: row.download!.id, action: 'cancel' })} className="mr-1 grid size-6 place-items-center rounded hover:bg-surface">
                  <X size={13} />
                </button>
              </>
            )}
            {view !== 'downloads' && (
              <button type="button" aria-label={tr('Quitar {name}', { name: row.title })} onClick={row.remove} className="mr-1 grid size-6 place-items-center rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100">
                <Trash2 size={13} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {view === 'history' && (
        <button type="button" onClick={() => { run({ type: 'clearHistory' }); setVisits([]) }} className="m-2 rounded-md border border-line px-3 py-1.5 hover:bg-line">
          {tr("Borrar todo el historial")}
        </button>
      )}
    </aside>
  )
}
