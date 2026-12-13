import { TRANSLATIONS } from './locales'
import { ZH } from './locales/zh'

export interface Language {
  id: string
  /** Name in its own language, so a user who cannot read the current one can still find theirs. */
  name: string
  rtl?: boolean
}

/** The first ten follow the column order of every row in `locales/`; Spanish is the source text. Chinese is a separate map (`locales/zh.ts`). */
export const LANGUAGES: Language[] = [
  { id: 'es', name: 'Español' },
  { id: 'en', name: 'English' },
  { id: 'gl', name: 'Galego' },
  { id: 'pt', name: 'Português' },
  { id: 'fr', name: 'Français' },
  { id: 'de', name: 'Deutsch' },
  { id: 'it', name: 'Italiano' },
  { id: 'hi', name: 'हिन्दी' },
  { id: 'ru', name: 'Русский' },
  { id: 'ar', name: 'العربية', rtl: true },
  { id: 'zh', name: '中文' }
]

export const DEFAULT_LANGUAGE = 'es'
export const isLanguage = (id: unknown): id is string => LANGUAGES.some((l) => l.id === id)
export const isRtl = (id: string): boolean => LANGUAGES.find((l) => l.id === id)?.rtl === true

/** Best supported language for an OS locale such as "pt-BR"; English when there is none. */
export const languageFor = (locale: string): string => {
  const base = locale.toLowerCase().split(/[-_]/)[0] ?? ''
  return isLanguage(base) ? base : 'en'
}

const column = (id: string): Map<string, string> => {
  if (id === 'zh') return new Map(ZH)
  const index = LANGUAGES.findIndex((l) => l.id === id)
  const map = new Map<string, string>()
  if (index > 0) for (const row of TRANSLATIONS) map.set(row[0], row[index]!)
  return map
}

let current = DEFAULT_LANGUAGE
let table = column(current)

export const setLanguage = (id: string): void => {
  if (!isLanguage(id) || id === current) return
  current = id
  table = column(id)
}
export const getLanguage = (): string => current

/** The text in the current language; the Spanish source when a translation is missing. `{name}` slots are filled from `vars`. */
export function tr(text: string, vars?: Record<string, string | number>): string {
  const out = table.get(text) ?? text
  return vars ? out.replace(/\{(\w+)\}/g, (_, key: string) => String(vars[key] ?? '')) : out
}
