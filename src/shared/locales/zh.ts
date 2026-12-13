import { ZH_APP } from './zh-app'
import { ZH_DEVTOOLS } from './zh-devtools'
import { ZH_MENUS } from './zh-menus'
import { ZH_PANELS } from './zh-panels'

/** [Spanish source, Chinese]. Chinese lives beside the 10-column rows instead of widening every one of them. */
export type Pair = readonly [string, string]

export const ZH: ReadonlyMap<string, string> = new Map([...ZH_APP, ...ZH_DEVTOOLS, ...ZH_PANELS, ...ZH_MENUS])
