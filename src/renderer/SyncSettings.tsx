import { useEffect, useState } from 'react'
import { errorText, services } from '../shared/services'
import { tr } from '../shared/i18n'

const button = 'rounded-md border border-line px-3 py-1.5 hover:bg-line disabled:opacity-40'

/** Keeps bookmarks in step across devices through an encrypted file in a folder another tool syncs. */
export function SyncSettings() {
  const [folder, setFolder] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [note, setNote] = useState('')

  useEffect(() => void services.syncFolder().then(setFolder, () => {}), [])

  return (
    <div className="grid gap-2">
      <h2 className="font-medium">{tr("Sincronizar marcadores")}</h2>
      <p className="text-muted">{tr("Los marcadores se cifran con tu frase antes de salir de este equipo. Pon la carpeta en Syncthing, Dropbox o similar y repite en tus otros equipos.")}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={button} onClick={() => void services.chooseSyncFolder().then(setFolder, (e) => setNote(errorText(e)))}>
          {tr("Elegir carpeta…")}
        </button>
        {folder && <span className="break-all font-mono text-xs text-muted">{folder}</span>}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          type="password"
          aria-label={tr("Frase de cifrado")}
          placeholder={tr("Frase de cifrado")}
          autoComplete="off"
          value={passphrase}
          onChange={(e) => setPassphrase(e.target.value)}
          className="h-8 min-w-0 flex-1 rounded-md border border-line bg-chrome px-2"
        />
        <button
          type="button"
          className={button}
          disabled={!folder || !passphrase}
          onClick={() => void services.syncBookmarks(passphrase).then((n) => setNote(tr('Sincronizado: {n} marcadores nuevos', { n })), (e) => setNote(errorText(e)))}
        >
          {tr("Sincronizar ahora")}
        </button>
      </div>
      <p role="status" className="min-h-5 text-muted">{note}</p>
    </div>
  )
}
