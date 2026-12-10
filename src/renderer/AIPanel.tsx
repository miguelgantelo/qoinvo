import { useEffect, useState } from 'react'
import { useResize } from './useResize'
import { errorText, services, type AiSettings, type Preview } from '../shared/services'
import { parseProposals, type Proposal } from '../shared/source'

export interface Selection {
  selector: string
  html: string
}

const field = 'h-7 min-w-0 rounded border border-line bg-chrome px-2 select-text'
const action = 'rounded-md border border-line px-2 py-0.5 hover:bg-line disabled:opacity-40'

export function AIPanel({ url, selection }: { url: string; selection: Selection | null }) {
  const [width, handle] = useResize('asistente', 384, 280, 800, 'left')
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [key, setKey] = useState('')
  const [question, setQuestion] = useState('')
  const [include, setInclude] = useState({ url: true, element: !!selection, console: true })
  const [files, setFiles] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [payload, setPayload] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [setup, setSetup] = useState(false)

  useEffect(() => {
    void services.aiSettings().then((loaded) => {
      setSettings(loaded)
      // Decided once: it must not collapse while the user is filling the form.
      setSetup(loaded.provider === 'anthropic' && !loaded.hasKey)
    })
    void services.listFiles().then(setFiles)
  }, [])

  const run = (work: () => Promise<unknown>) => {
    setError('')
    setBusy(true)
    void work()
      .catch((reason) => setError(errorText(reason)))
      .finally(() => setBusy(false))
  }
  // Anything that changes what would be sent discards the reviewed payload.
  const edit = <T,>(set: (value: T) => void) => (value: T) => {
    setPayload(null)
    set(value)
  }

  if (!settings) return null
  const host = settings.baseUrl ? URL.parse(settings.baseUrl)?.host : settings.provider === 'anthropic' ? 'api.anthropic.com' : 'tu servidor'

  const build = () =>
    run(async () => {
      const parts = [question]
      if (include.url) parts.push(`Page URL: ${url}`)
      if (include.element && selection) parts.push(`Selected element ${selection.selector}:\n${selection.html.slice(0, 4000)}`)
      if (include.console) {
        const entries = (await services.consoleEntries()).filter((e) => e.level === 'error' || e.level === 'warning').slice(-20)
        if (entries.length) parts.push(`Console:\n${entries.map((e) => `${e.level}: ${e.text} ${e.source}`).join('\n')}`)
      }
      for (const file of picked) parts.push(`File ${file}:\n~~~~\n${await services.readFile(file)}\n~~~~`)
      setPayload(parts.join('\n\n'))
    })

  const save = () =>
    run(async () => {
      setSettings(await services.saveAiSettings(settings, key))
      setKey('')
      setPayload(null)
    })

  return (
    <div className="relative flex shrink-0" style={{ width }}>
      {handle}
    <aside aria-label="Asistente de IA" className="flex w-full flex-col gap-2 overflow-auto border-l border-line bg-surface p-3 text-xs">
      <details open={setup} onToggle={(e) => setSetup(e.currentTarget.open)}>
        <summary className="cursor-pointer font-medium">Proveedor</summary>
        <div className="grid gap-1 pt-1">
          <select aria-label="Proveedor" value={settings.provider} onChange={(e) => setSettings({ ...settings, provider: e.target.value as AiSettings['provider'] })} className={field}>
            <option value="anthropic">Anthropic</option>
            <option value="openai">Compatible con OpenAI (incluye servidores locales)</option>
          </select>
          <input aria-label="Modelo" placeholder="Modelo" value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} className={field} />
          <input aria-label="URL base" placeholder={settings.provider === 'openai' ? 'http://localhost:11434/v1' : 'URL base (opcional)'} value={settings.baseUrl} onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })} className={field} />
          <input aria-label="Clave de API" type="password" placeholder={settings.hasKey ? 'Clave guardada — escribe para cambiarla' : 'Clave de API'} value={key} onChange={(e) => setKey(e.target.value)} className={field} />
          <button type="button" className={action} onClick={save}>Guardar proveedor</button>
        </div>
      </details>

      <textarea aria-label="Pregunta" rows={3} placeholder="¿Qué quieres que revise?" value={question} onChange={(e) => edit(setQuestion)(e.target.value)} className="rounded border border-line bg-chrome p-2 select-text" />
      <div className="flex flex-wrap gap-3">
        {(['url', 'element', 'console'] as const).map((name) => (
          <label key={name} className="flex items-center gap-1">
            <input type="checkbox" disabled={name === 'element' && !selection} checked={include[name]} onChange={(e) => edit(setInclude)({ ...include, [name]: e.target.checked })} />
            {name === 'element' ? `elemento ${selection?.selector ?? '(elige uno en el inspector)'}` : name === 'url' ? 'dirección' : 'consola'}
          </label>
        ))}
      </div>
      {files.length > 0 && (
        <details>
          <summary>Archivos del proyecto ({picked.length} elegidos)</summary>
          <div className="max-h-40 overflow-auto">
            {files.map((file) => (
              <label key={file} className="flex items-center gap-1">
                <input type="checkbox" checked={picked.includes(file)} onChange={(e) => edit(setPicked)(e.target.checked ? [...picked, file] : picked.filter((f) => f !== file))} />
                {file}
              </label>
            ))}
          </div>
        </details>
      )}
      <button type="button" className={action} disabled={!question.trim() || busy} onClick={build}>Revisar lo que se enviará</button>
      {payload !== null && (
        <>
          <textarea aria-label="Datos a enviar" rows={10} value={payload} onChange={(e) => setPayload(e.target.value)} className="rounded border border-accent bg-chrome p-2 font-mono select-text" />
          <button type="button" className={action} disabled={busy} onClick={() => run(async () => { setReply(''); setReply(await services.askAi(payload)) })}>
            Enviar a {host}
          </button>
        </>
      )}
      {busy && <p role="status">Trabajando…</p>}
      {error && <p role="alert">{error}</p>}
      {reply && (
        <>
          <pre aria-label="Respuesta" className="overflow-auto font-sans whitespace-pre-wrap select-text">{reply}</pre>
          {parseProposals(reply).map((proposal, i) => (
            <Change key={`${reply.length}-${i}`} proposal={proposal} />
          ))}
        </>
      )}
    </aside>
    </div>
  )
}

function Change({ proposal }: { proposal: Proposal }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState('')
  const show = () => void services.previewReplace(proposal.file, proposal.search, proposal.replace).then(setPreview, (r) => setMessage(errorText(r)))
  const accept = () =>
    void services.applyEdit(preview!).then(
      () => {
        setPreview(null)
        setMessage('Aplicado. Página recargada: comprueba el resultado.')
        window.browser.run({ type: 'reload' })
      },
      (r) => setMessage(errorText(r))
    )
  return (
    <div className="grid gap-1 rounded border border-line p-2">
      <strong>Cambio propuesto: {proposal.file}</strong>
      {preview ? (
        <>
          <pre className="overflow-auto font-mono select-text">{preview.diff}</pre>
          <button type="button" className={action} onClick={accept}>Aprobar y aplicar</button>
        </>
      ) : (
        <button type="button" className={action} onClick={show}>Ver diferencias</button>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}
