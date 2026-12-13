import { APP } from './app'
import { DEVTOOLS } from './devtools'
import { PANELS } from './panels'
import { MENUS } from './menus'

/** [Spanish source, en, gl, pt, fr, de, it, hi, ru, ar]: the order of LANGUAGES, so a row cannot be misaligned. */
export type Row = readonly [string, string, string, string, string, string, string, string, string, string]

export const TRANSLATIONS: readonly Row[] = [...APP, ...DEVTOOLS, ...PANELS, ...MENUS]
