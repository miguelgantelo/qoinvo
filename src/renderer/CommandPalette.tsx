import { useState } from 'react'
import { tr } from '../shared/i18n'

export interface PaletteCommand {
  label: string
  run: () => void
}

export function CommandPalette({ commands, onClose }: { commands: PaletteCommand[]; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const shown = commands.filter((c) => c.label.toLowerCase().includes(query.toLowerCase()))
  const choose = (command?: PaletteCommand) => {
    if (!command) return
    onClose()
    command.run()
  }

  return (
    <div role="dialog" aria-label={tr("Paleta de órdenes")} className="mx-auto grid max-w-md gap-1 p-6">
      <input
        autoFocus
        aria-label={tr("Orden")}
        placeholder={tr("Escribe una orden")}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose()
          if (e.key === 'Enter') choose(shown[index])
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % (shown.length || 1))
          }
        }}
        className="h-9 rounded-md border border-line bg-chrome px-3 select-text"
      />
      <div role="listbox">
        {shown.map((command, i) => (
          <button key={command.label} type="button" role="option" aria-selected={i === index} onClick={() => choose(command)} className="block w-full rounded px-3 py-1 text-left hover:bg-line aria-selected:bg-line">
            {command.label}
          </button>
        ))}
      </div>
    </div>
  )
}
