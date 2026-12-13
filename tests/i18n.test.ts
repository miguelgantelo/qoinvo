import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LANGUAGES, getLanguage, isRtl, languageFor, setLanguage, tr } from '../src/shared/i18n'
import { TRANSLATIONS } from '../src/shared/locales'
import { ZH } from '../src/shared/locales/zh'

const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : /\.tsx?$/.test(path) ? [path] : []
  })

const KEY = /\btr\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)")/g
const unescape = (s: string): string => s.replace(/\\(['"])/g, '$1').replace(/\\n/g, '\n')
const slots = (s: string): string => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',')

const used = new Set<string>()
for (const file of walk('src').filter((f) => !f.includes('/locales/') && !f.endsWith('i18n.ts'))) {
  for (const m of readFileSync(file, 'utf8').matchAll(KEY)) used.add(unescape(m[1] ?? m[2]!))
}

describe('i18n', () => {
  it('has a non-empty entry for every language in every row', () => {
    for (const row of TRANSLATIONS) {
      expect(row).toHaveLength(10)
      row.forEach((text, i) => expect(text.trim(), `${row[0]} [${LANGUAGES[i]!.id}]`).not.toBe(''))
    }
  })

  it('translates every row into Chinese, keeps its slots, and has no stray keys', () => {
    const keys = new Set(TRANSLATIONS.map((r) => r[0]))
    expect(TRANSLATIONS.filter((r) => !ZH.get(r[0])?.trim()).map((r) => r[0])).toEqual([])
    for (const [key, text] of ZH) expect(slots(text), key).toBe(slots(key))
    expect([...ZH.keys()].filter((k) => !keys.has(k))).toEqual([])
  })

  it('keeps the same {slots} in every language', () => {
    for (const row of TRANSLATIONS) row.forEach((text, i) => expect(slots(text), `${row[0]} [${LANGUAGES[i]!.id}]`).toBe(slots(row[0])))
  })

  it('has no duplicate keys', () => {
    const keys = TRANSLATIONS.map((r) => r[0])
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([])
  })

  it('translates every string passed to tr()', () => {
    const known = new Set(TRANSLATIONS.map((r) => r[0]))
    expect([...used].filter((k) => !known.has(k))).toEqual([])
  })

  it('switches language, fills slots and falls back to the source text', () => {
    setLanguage('en')
    expect(tr('Cerrar {title}', { title: 'x' })).toBe('Close x')
    expect(tr('texto sin traducir')).toBe('texto sin traducir')
    setLanguage('ar')
    expect(isRtl(getLanguage())).toBe(true)
    setLanguage('zh')
    expect(tr('Cerrar {title}', { title: 'x' })).toBe('关闭 x')
    setLanguage('es')
    expect(tr('Cerrar {title}', { title: 'x' })).toBe('Cerrar x')
  })

  it('maps OS locales to a supported language', () => {
    expect([languageFor('pt-BR'), languageFor('ES'), languageFor('ja-JP'), languageFor('zh-CN')]).toEqual(['pt', 'es', 'en', 'zh'])
  })
})
