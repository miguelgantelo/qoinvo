import { useEffect, useState } from 'react'
import { errorText, services, type AiSettings } from '../shared/services'
import { tr } from '../shared/i18n'

export const AI_SAVED = 'qoinvo:ai-saved'
const REVIEW_KEY = 'ai-review'
/** On unless the user turns it off: page addresses and console errors can carry tokens and personal data. */
export const reviewBeforeSend = (): boolean => localStorage.getItem(REVIEW_KEY) !== '0'
const field = 'h-9 min-w-0 rounded-lg border border-line bg-chrome px-2 select-text'

/** Provider, model and key of the assistant. Lives in Settings; the chat itself only reads the result. */
export function AISettingsForm() {
  const [settings, setSettings] = useState<AiSettings | null>(null)
  const [key, setKey] = useState('')
  const [note, setNote] = useState('')
  const [failed, setFailed] = useState(false)
  const [review, setReview] = useState(reviewBeforeSend)

  useEffect(() => {
    void services.aiSettings().then(setSettings)
  }, [])
  if (!settings) return null

  const save = () =>
    void services.saveAiSettings(settings, key).then(
      (saved) => {
        setSettings(saved)
        setKey('')
        setFailed(false)
        setNote(tr('Guardado.'))
        window.dispatchEvent(new Event(AI_SAVED))
      },
      (reason) => {
        setFailed(true)
        setNote(errorText(reason))
      }
    )

  return (
    <fieldset className="grid gap-2">
      <legend className="mb-2 font-medium">{tr("Asistente de IA")}</legend>
      <p className="text-muted">{tr("Elige qué modelo responde en el chat. Anthropic usa tu clave de API; «Compatible con OpenAI» sirve para Ollama, LM Studio y servidores propios. La clave se queda en este equipo y solo se envía a este proveedor.")}</p>
      <select aria-label={tr("Proveedor")} value={settings.provider} onChange={(e) => setSettings({ ...settings, provider: e.target.value as AiSettings['provider'] })} className={field}>
        <option value="anthropic">{tr("Anthropic")}</option>
        <option value="openai">{tr("Compatible con OpenAI (incluye servidores locales)")}</option>
      </select>
      <input aria-label={tr("Modelo")} placeholder={tr("Modelo")} value={settings.model} onChange={(e) => setSettings({ ...settings, model: e.target.value })} className={field} />
      <input aria-label={tr("URL base")} placeholder={settings.provider === 'openai' ? 'http://localhost:11434/v1' : 'URL base (opcional)'} value={settings.baseUrl} onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })} className={field} />
      <input aria-label={tr("Clave de API")} type="password" placeholder={settings.hasKey ? 'Clave guardada — escribe para cambiarla' : 'Clave de API'} value={key} onChange={(e) => setKey(e.target.value)} className={field} />
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={review} onChange={(e) => { localStorage.setItem(REVIEW_KEY, e.target.checked ? '1' : '0'); setReview(e.target.checked) }} />
        {tr("Revisar y editar el texto exacto antes de cada envío")}
      </label>
      <button type="button" onClick={save} className="h-9 rounded-lg border border-line px-3 hover:bg-line">{tr("Guardar proveedor")}</button>
      {note && <p role={failed ? 'alert' : 'status'}>{note}</p>}
    </fieldset>
  )
}
