import { Settings2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useResize } from './useResize'
import { errorText, services, type AiSettings, type Preview } from '../shared/services'
import { parseProposals, type Proposal } from '../shared/source'

export interface Selection {
  selector: string
  html: string
}

const field = 'h-7 min-w-0 rounded border border-line bg-chrome px-2 select-text'
const action = 'rounded-md border border-line px-2 py-0.5 hover:bg-line disabled:opacity-40'
const HISTORY_TURNS = 3
const HISTORY_CHARS = 2000

interface Turn {
  role: 'user' | 'assistant' | 'error'
  text: string
}

export function AIPanel({ url, selection }: { url: string; selection: Selection | null }) {
  const [width, handle] = useResize('asistente', 384, 280, 800, 'left')
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [key, setKey] = useState('')
  const [question, setQuestion] = useState('')
  const [include, setInclude] = useState({ url: true, element: !!selection, console: true })
  const [files, setFiles] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [payload, setPayload] = useState<string | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const [setup, setSetup] = useState(false)
  const [setupError, setSetupError] = useState('')
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    void services.aiSettings().then((loaded) => {
      setSettings(loaded)
      // Decided once: it must not collapse while the user is filling the form.
      setSetup(loaded.provider === 'anthropic' && !loaded.hasKey)
    })
    void services.listFiles().then(setFiles)
  }, [])
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' })
  }, [turns, payload, busy])

  const say = (turn: Turn) => setTurns((all) => [...all, turn])
  // Anything that changes what would be sent discards the reviewed payload.
  const edit = <T,>(set: (value: T) => void) => (value: T) => {
    setPayload(null)
    set(value)
  }

  if (!settings) return null
  const host = settings.baseUrl ? URL.parse(settings.baseUrl)?.host : settings.provider === 'anthropic' ? 'api.anthropic.com' : 'tu servidor'
  const configured = settings.hasKey || settings.provider === 'openai'

  const build = async () => {
    const parts = [question]
    const earlier = turns.filter((t) => t.role !== 'error').slice(-HISTORY_TURNS * 2)
    if (earlier.length) parts.push(`Conversation so far:\n${earlier.map((t) => `${t.role}: ${t.text.slice(0, HISTORY_CHARS)}`).join('\n')}`)
    if (include.url) parts.push(`Page URL: ${url}`)
    if (include.element && selection) parts.push(`Selected element ${selection.selector}:\n${selection.html.slice(0, 4000)}`)
    if (include.console) {
      const entries = (await services.consoleEntries()).filter((e) => e.level === 'error' || e.level === 'warning').slice(-20)
      if (entries.length) parts.push(`Console:\n${entries.map((e) => `${e.level}: ${e.text} ${e.source}`).join('\n')}`)
    }
    for (const file of picked) parts.push(`File ${file}:\n~~~~\n${await services.readFile(file)}\n~~~~`)
    return parts.join('\n\n')
  }

  const prepare = () => {
    if (!question.trim() || busy) return
    setBusy(true)
    void build()
      .then(setPayload, (reason) => say({ role: 'error', text: errorText(reason) }))
      .finally(() => setBusy(false))
  }

  const send = () => {
    if (payload === null) return
    const sent = payload
    const asked = question
    setPayload(null)
    setQuestion('')
    say({ role: 'user', text: asked })
    setBusy(true)
    void services
      .askAi(sent)
      .then((reply) => say({ role: 'assistant', text: reply }), (reason) => say({ role: 'error', text: errorText(reason) }))
      .finally(() => setBusy(false))
  }

  const save = () => {
    setSetupError('')
    void services.saveAiSettings(settings, key).then(
      (saved) => {
        setSettings(saved)
        setKey('')
        setPayload(null)
        setSetup(false)
      },
      (reason) => setSetupError(errorText(reason))
    )
  }

  const chip = (label: string, on: boolean, toggle: () => void, disabled = false) => (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      onClick={toggle}
      className={`rounded-full border px-2 py-0.5 disabled:opacity-40 ${on ? 'border-accent bg-accent/15' : 'border-line hover:bg-line'}`}
    >
      {label}
    </button>
  )

  return (
    <div className="relative flex shrink-0" style={{ width }}>
      {handle}
      <aside aria-label="Asistente de IA" className="flex h-full w-full flex-col overflow-hidden border-l border-line bg-surface text-xs">
        <header className="flex items-center gap-2 border-b border-line px-3 py-2">
          <strong className="flex-1">Asistente</strong>
          <span className="truncate text-muted">{settings.model || 'sin modelo'} · {host}</span>
          <button type="button" aria-label="Configurar proveedor" aria-pressed={setup} title="Configurar proveedor" className="grid size-6 place-items-center rounded hover:bg-line" onClick={() => setSetup((open) => !open)}>
            <Settings2 size={14} />
          </button>
        </header>

        {setup && (
          <div className="grid gap-1 border-b border-line p-3">
            <p className="text-muted">¿Qué modelo responde? Anthropic usa tu clave de API; «Compatible con OpenAI» sirve para Ollama, LM Studio y servidores propios.</p>
            <select aria-label="Proveedor" value={settings.provider} onChange={(e) => setSettings({ ...settings, provider: e.target.value as AiSettings['provider'] })} className={field}>
              <option value="anthropic">Anthropic</option>
              <option value="openai">Compatible con OpenAI (incluye servidores locales)</option>
            </select>
            <input aria-label="Modelo" placeholder="Modelo" value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} className={field} />
            <input aria-label="URL base" placeholder={settings.provider === 'openai' ? 'http://localhost:11434/v1' : 'URL base (opcional)'} value={settings.baseUrl} onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })} className={field} />
            <input aria-label="Clave de API" type="password" placeholder={settings.hasKey ? 'Clave guardada — escribe para cambiarla' : 'Clave de API'} value={key} onChange={(e) => setKey(e.target.value)} className={field} />
            <button type="button" className={action} onClick={save}>Guardar proveedor</button>
            {setupError && <p role="alert">{setupError}</p>}
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3" role="log" aria-label="Conversación">
          {turns.length === 0 && payload === null && (
            <div className="grid gap-1 text-muted">
              <p>Pregunta sobre la página que tienes abierta: un estilo que no se aplica, un error de la consola, un elemento que se ve mal.</p>
              <p>Solo se envía lo que marques debajo, y antes de enviar ves el texto exacto. Nada se cambia en tu código sin que lo apruebes.</p>
            </div>
          )}
          {turns.map((turn, i) =>
            turn.role === 'user' ? (
              <p key={i} className="ml-8 self-end rounded-lg bg-accent/15 px-3 py-2 whitespace-pre-wrap select-text">{turn.text}</p>
            ) : turn.role === 'error' ? (
              <p key={i} role="alert" className="rounded-lg border border-line px-3 py-2">{turn.text}</p>
            ) : (
              <div key={i} className="mr-4 grid gap-2">
                <p aria-label="Respuesta" className="rounded-lg bg-chrome px-3 py-2 whitespace-pre-wrap select-text">{turn.text}</p>
                {parseProposals(turn.text).map((proposal, n) => (
                  <Change key={`${i}-${n}`} proposal={proposal} />
                ))}
              </div>
            )
          )}
          {payload !== null && (
            <div className="grid gap-1 rounded-lg border border-accent p-2">
              <label htmlFor="ai-payload" className="font-medium">Esto es lo que se enviará. Puedes editarlo.</label>
              <textarea id="ai-payload" aria-label="Datos a enviar" rows={9} value={payload} onChange={(e) => setPayload(e.target.value)} className="rounded border border-line bg-chrome p-2 font-mono select-text" />
              <div className="flex gap-1">
                <button type="button" className={`${action} flex-1`} disabled={busy} onClick={send}>Enviar a {host}</button>
                <button type="button" className={action} onClick={() => setPayload(null)}>Cancelar</button>
              </div>
            </div>
          )}
          {busy && payload === null && <p role="status" className="text-muted">Pensando…</p>}
          <div ref={end} />
        </div>

        <div className="grid gap-2 border-t border-line p-3">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Contexto que se adjunta">
            {chip('Dirección', include.url, () => edit(setInclude)({ ...include, url: !include.url }))}
            {chip(selection ? `Elemento ${selection.selector.split(' > ').pop()}` : 'Elemento', include.element && !!selection, () => edit(setInclude)({ ...include, element: !include.element }), !selection)}
            {chip('Consola', include.console, () => edit(setInclude)({ ...include, console: !include.console }))}
            {files.length > 0 && (
              <details className="relative">
                <summary className={`cursor-pointer rounded-full border px-2 py-0.5 ${picked.length ? 'border-accent bg-accent/15' : 'border-line hover:bg-line'}`}>Archivos ({picked.length})</summary>
                <div className="absolute bottom-full z-10 mb-1 max-h-48 w-64 overflow-auto rounded border border-line bg-surface p-2 shadow-lg">
                  {files.map((file) => (
                    <label key={file} className="flex items-center gap-1">
                      <input type="checkbox" checked={picked.includes(file)} onChange={(e) => edit(setPicked)(e.target.checked ? [...picked, file] : picked.filter((f) => f !== file))} />
                      {file}
                    </label>
                  ))}
                </div>
              </details>
            )}
          </div>
          <div className="flex items-end gap-1">
            <textarea
              aria-label="Pregunta"
              rows={2}
              placeholder={configured ? 'Pregunta sobre esta página…' : 'Configura primero el proveedor (el engranaje)'}
              value={question}
              onChange={(e) => edit(setQuestion)(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  prepare()
                }
              }}
              className="min-w-0 flex-1 resize-none rounded border border-line bg-chrome p-2 select-text"
            />
            <button type="button" className={`${action} h-9`} disabled={!question.trim() || busy || !configured} onClick={prepare}>Enviar</button>
          </div>
        </div>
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
