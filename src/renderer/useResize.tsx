import { tr } from '../shared/i18n'
import { useState, type PointerEvent as ReactPointerEvent, type ReactElement } from 'react'

/** Size of a panel that the user drags by its inner edge; remembered per panel. The panel must be `relative`. */
export function useResize(key: string, initial: number, min: number, max: number, edge: 'left' | 'top'): [number, ReactElement] {
  const storeKey = `size-${key}`
  const [size, setSize] = useState(() => Math.min(max, Math.max(min, Number(localStorage.getItem(storeKey)) || initial)))
  const start = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const move = (e: PointerEvent): void => {
      const next = Math.round(Math.min(max, Math.max(min, edge === 'left' ? innerWidth - e.clientX : innerHeight - e.clientY)))
      setSize(next)
      localStorage.setItem(storeKey, String(next))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('lostpointercapture', () => handle.removeEventListener('pointermove', move), { once: true })
  }
  const handle = (
    <div
      role="separator"
      aria-orientation={edge === 'left' ? 'vertical' : 'horizontal'}
      aria-label={tr('Redimensionar {name}', { name: key })}
      onPointerDown={start}
      className={`absolute z-10 hover:bg-accent ${edge === 'left' ? 'inset-y-0 left-0 w-1.5 cursor-col-resize' : 'inset-x-0 top-0 h-1.5 cursor-row-resize'}`}
    />
  )
  return [size, handle]
}
