import { Settings2 } from 'lucide-react'
import { AI_SAVED, reviewBeforeSend } from './AISettings'
import { useEffect, useRef, useState } from 'react'
import { useResize } from './useResize'
import { errorText, services, type AiSettings, type Preview } from '../shared/services'
import { parseProposals, type Proposal } from '../shared/source'
import { tr } from '../shared/i18n'

export interface Selection {
  selector: string
  html: string
}

const action = 'rounded-md border border-line px-2 py-0.5 hover:bg-line disabled:opacity-40'
const HISTORY_TURNS = 3
const HISTORY_CHARS = 2000

interface Turn {
  role: 'user' | 'assistant' | 'error'
  text: string
  /** Files attached to the question: the only ones an answer may propose to change. */
  files?: string[]
}

// Shown through tr() where they are rendered.
const SUGGESTIONS = ['¿Por qué se ve mal este elemento?', 'Explica los errores de la consola', '¿Qué reglas CSS afectan a esto?']

export function AIPanel({ url, selection, onConfigure }: { url: string; selection: Selection | null; onConfigure: () => void }) {
  const [width, handle] = useResize('asistente', 384, 280, 800, 'left')
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [question, setQuestion] = useState('')
  const [include, setInclude] = useState({ url: true, element: !!selection, console: true })
  const [files, setFiles] = useState<string[]>([])
  const [picked, setPicked] = useState<string[]>([])
  const [payload, setPayload] = useState<string | null>(null)
  const [turns, setTurns] = useState<Turn[]>([])
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const load = () => void services.aiSettings().then(setSettings)
    load()
    void services.listFiles().then(setFiles)
    // The provider is edited in Settings; reload when it is saved there.
    window.addEventListener(AI_SAVED, load)
    return () => window.removeEventListener(AI_SAVED, load)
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
    void build().then(
      (text) => {
        if (reviewBeforeSend()) {
          setPayload(text)
          setBusy(false)
        } else dispatch(text)
      },
      (reason) => {
        say({ role: 'error', text: errorText(reason) })
        setBusy(false)
      }
    )
  }

  const send = () => {
    if (payload !== null) dispatch(payload)
  }

  const dispatch = (sent: string) => {
    const asked = question
    const attached = picked
    setPayload(null)
    setQuestion('')
    say({ role: 'user', text: asked })
    setBusy(true)
    void services
      .askAi(sent)
      .then((reply) => say({ role: 'assistant', text: reply, files: attached }), (reason) => say({ role: 'error', text: errorText(reason) }))
      .finally(() => setBusy(false))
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
      <aside aria-label={tr("Asistente de IA")} className="flex h-full w-full flex-col overflow-hidden border-l border-line bg-surface text-xs">
        <header className="flex items-center gap-2 border-b border-line px-3 py-2">
          <strong className="flex-1">{tr("Asistente")}</strong>
          {configured && <span className="truncate text-muted">{settings.model || 'sin modelo'} · {host}</span>}
          <button type="button" aria-label={tr("Ajustes del asistente")} title={tr("Ajustes del asistente")} className="grid size-6 place-items-center rounded hover:bg-line" onClick={onConfigure}>
            <Settings2 size={14} />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto p-3" role="log" aria-label={tr("Conversación")}>
          {turns.length === 0 && payload === null && (
            <div className="m-auto grid max-w-64 justify-items-center gap-3 text-center">
              {configured ? (
                <>
                  <p className="text-base font-medium">{tr("¿En qué te ayudo con esta página?")}</p>
                  <p className="text-muted">{tr("Solo se envía lo que marques abajo, y antes ves el texto exacto. Nada se cambia en tu código sin que lo apruebes.")}</p>
                  <div className="grid w-full gap-1">
                    {SUGGESTIONS.map((text) => (
                      <button key={text} type="button" className="rounded-lg border border-line px-3 py-2 text-left hover:bg-line" onClick={() => edit(setQuestion)(tr(text))}>
                        {tr(text)}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <>
                  <p className="text-base font-medium">{tr("Falta elegir el modelo")}</p>
                  <p className="text-muted">{tr("Añade tu proveedor y tu clave de API en Ajustes para empezar a chatear.")}</p>
                  <button type="button" className="rounded-lg border border-accent bg-accent/15 px-3 py-2" onClick={onConfigure}>{tr("Configurar el asistente")}</button>
                </>
              )}
            </div>
          )}
          {turns.map((turn, i) =>
            turn.role === 'user' ? (
              <p key={i} className="ml-8 self-end rounded-lg bg-accent/15 px-3 py-2 whitespace-pre-wrap select-text">{turn.text}</p>
            ) : turn.role === 'error' ? (
              <p key={i} role="alert" className="rounded-lg border border-line px-3 py-2">{turn.text}</p>
            ) : (
              <div key={i} className="mr-4 grid gap-2">
                <p aria-label={tr("Respuesta")} className="rounded-lg bg-chrome px-3 py-2 whitespace-pre-wrap select-text">{turn.text}</p>
                {parseProposals(turn.text).filter((proposal) => turn.files?.includes(proposal.file)).map((proposal, n) => (
                  <Change key={`${i}-${n}`} proposal={proposal} />
                ))}
              </div>
            )
          )}
          {payload !== null && (
            <div className="grid gap-1 rounded-lg border border-accent p-2">
              <label htmlFor="ai-payload" className="font-medium">{tr("Esto es lo que se enviará. Puedes editarlo.")}</label>
              <textarea id="ai-payload" aria-label={tr("Datos a enviar")} rows={9} value={payload} onChange={(e) => setPayload(e.target.value)} className="rounded border border-line bg-chrome p-2 font-mono select-text" />
              <div className="flex gap-1">
                <button type="button" className={`${action} flex-1`} disabled={busy} onClick={send}>Enviar a {host}</button>
                <button type="button" className={action} onClick={() => setPayload(null)}>{tr("Cancelar")}</button>
              </div>
            </div>
          )}
          {busy && payload === null && <p role="status" className="text-muted">{tr("Pensando…")}</p>}
          <div ref={end} />
        </div>

        <div className="grid gap-2 border-t border-line p-3">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label={tr("Contexto que se adjunta")}>
            {chip(tr('Dirección'), include.url, () => edit(setInclude)({ ...include, url: !include.url }))}
            {chip(selection ? tr('Elemento {name}', { name: selection.selector.split(' > ').pop() ?? '' }) : tr('Elemento'), include.element && !!selection, () => edit(setInclude)({ ...include, element: !include.element }), !selection)}
            {chip(tr('Consola'), include.console, () => edit(setInclude)({ ...include, console: !include.console }))}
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
              aria-label={tr("Pregunta")}
              rows={2}
              placeholder={configured ? tr('Pregunta sobre esta página…') : tr('Configura primero el asistente en Ajustes')}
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
            <button type="button" className={`${action} h-9`} disabled={!question.trim() || busy || !configured} onClick={prepare}>{tr("Enviar")}</button>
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
        setMessage(tr('Aplicado. Página recargada: comprueba el resultado.'))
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
          <button type="button" className={action} onClick={accept}>{tr("Aprobar y aplicar")}</button>
        </>
      ) : (
        <button type="button" className={action} onClick={show}>{tr("Ver diferencias")}</button>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  )
}
