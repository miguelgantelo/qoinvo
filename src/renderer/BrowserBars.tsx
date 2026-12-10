import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, Download as DownloadIcon, X } from 'lucide-react'
import type { Download } from '../shared/ipc'

const button = 'grid size-7 place-items-center rounded-md hover:bg-line'

export function FindBar({ found, onClose }: { found: string; onClose: () => void }) {
  const [text, setText] = useState('')
  const search = (value: string, forward: boolean, first: boolean) => window.browser.run({ type: 'find', text: value, forward, first })
  // Highlights go away with the bar.
  useEffect(() => () => window.browser.run({ type: 'findStop' }), [])

  return (
    <div role="search" className="flex items-center justify-end gap-1 border-b border-line bg-surface px-2 py-1">
      <input
        autoFocus
        aria-label="Buscar en la página"
        placeholder="Buscar en la página"
        value={text}
        spellCheck={false}
        className="h-7 w-64 rounded-md border border-line bg-chrome px-2 select-text"
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setText(e.target.value)
          search(e.target.value, true, true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          if (e.key === 'Enter' && text) search(text, !e.shiftKey, false)
        }}
      />
      <output aria-label="Coincidencias" className="w-14 text-center text-muted">
        {text && found}
      </output>
      <button type="button" className={button} aria-label="Coincidencia anterior" onClick={() => text && search(text, false, false)}>
        <ChevronUp size={15} />
      </button>
      <button type="button" className={button} aria-label="Coincidencia siguiente" onClick={() => text && search(text, true, false)}>
        <ChevronDown size={15} />
      </button>
      <button type="button" className={button} aria-label="Cerrar búsqueda" onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  )
}

const STATES = { completed: 'Completada', cancelled: 'Cancelada', interrupted: 'Interrumpida' }

export function DownloadBar({ downloads }: { downloads: Download[] }) {
  return (
    <div role="region" aria-label="Descargas" className="flex items-center gap-2 overflow-x-auto border-t border-line bg-surface px-3 py-1.5">
      <DownloadIcon size={15} className="shrink-0 text-accent" />
      {downloads.map((download) => (
        <button
          key={download.id}
          type="button"
          disabled={download.state !== 'completed'}
          title={download.state === 'completed' ? 'Mostrar en la carpeta' : undefined}
          className="flex shrink-0 items-center gap-2 rounded-md border border-line px-2 py-0.5 enabled:hover:bg-line"
          onClick={() => window.browser.run({ type: 'showDownload', id: download.id })}
        >
          <span className="max-w-56 truncate">{download.name}</span>
          <span className="text-muted">{download.state === 'progressing' ? `${download.percent}%` : STATES[download.state]}</span>
        </button>
      ))}
      <button type="button" className={`${button} ml-auto shrink-0`} aria-label="Limpiar descargas" onClick={() => window.browser.run({ type: 'clearDownloads' })}>
        <X size={14} />
      </button>
    </div>
  )
}
