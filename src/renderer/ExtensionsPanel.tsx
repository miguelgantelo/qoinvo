import { useEffect, useState, type ReactNode } from 'react'
import { useResize } from './useResize'
import { errorText, services, type ExtensionInfo } from '../shared/services'
import { tr } from '../shared/i18n'

const BUTTON = 'rounded-md border border-line px-2.5 py-1 hover:bg-line'

export function ExtensionsPanel() {
  const [width, handle] = useResize('extensiones', 320, 260, 700, 'left')
  const [mine, setMine] = useState<ExtensionInfo[]>([])
  const [available, setAvailable] = useState<ExtensionInfo[]>([])
  const [error, setError] = useState('')

  const refresh = async () => {
    setMine(await services.extensions())
    setAvailable(await services.chromeExtensions())
  }
  const act = (action: () => Promise<unknown>) => {
    setError('')
    action()
      .then(refresh)
      .catch((reason) => setError(errorText(reason)))
  }
  useEffect(() => act(async () => {}), [])

  return (
    <div className="relative flex shrink-0" style={{ width }}>
      {handle}
    <aside aria-label={tr("Panel de extensiones")} className="flex w-full flex-col gap-3 overflow-auto border-l border-line p-3">
      <h2 className="text-base font-semibold">{tr("Extensiones")}</h2>
      <p className="text-muted">
        {tr('Una extensión puede leer y cambiar las páginas que visitas: añade solo las de confianza. Aquí funciona solo parte de la API de extensiones de Chrome, así que algunas no irán.')}
      </p>
      {error && <p role="alert" className="text-red-600 select-text">{error}</p>}

      {mine.map((extension) => (
        <Card key={extension.key} extension={extension}>
          {extension.openable && (
            <button type="button" className={BUTTON} onClick={() => act(() => services.openExtension(extension.key))}>
              {tr("Abrir")}
            </button>
          )}
          <button type="button" className={BUTTON} onClick={() => act(() => services.removeExtension(extension.key))}>
            {tr("Quitar")}
          </button>
        </Card>
      ))}
      <button type="button" className={BUTTON} onClick={() => act(() => services.addExtensionFolder())}>
        {tr("Añadir desde carpeta…")}
      </button>

      <h3 className="mt-2 font-semibold">{tr("Instaladas en tu Chrome")}</h3>
      {available.length === 0 && <p className="text-muted">{tr("No hay más que importar.")}</p>}
      {available.map((extension) => (
        <Card key={extension.key} extension={extension}>
          <button type="button" className={BUTTON} onClick={() => act(() => services.importExtension(extension.key))}>
            {tr("Añadir")}
          </button>
        </Card>
      ))}
      <p className="text-muted">{tr("Recarga las páginas abiertas después de añadir o quitar. No se copian tus datos ni ajustes de Chrome.")}</p>
    </aside>
    </div>
  )
}

function Card({ extension, children }: { extension: ExtensionInfo; children: ReactNode }) {
  return (
    <article aria-label={extension.name} className="grid gap-1.5 rounded-xl border border-line bg-chrome p-3">
      <div className="font-medium">
        {extension.name} <span className="text-muted">{extension.version}</span>
      </div>
      {extension.permissions.length > 0 && (
        <details>
          <summary className="text-muted">{extension.permissions.length} permisos</summary>
          <p className="break-all select-text">{extension.permissions.join(', ')}</p>
        </details>
      )}
      {extension.error && <p className="text-red-600 select-text">{extension.error}</p>}
      <div className="flex gap-2">{children}</div>
    </article>
  )
}
