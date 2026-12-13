import type { WebContents } from 'electron'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tr } from '../shared/i18n'
import type { Issue, Performance, WidthReport } from '../shared/services'

const axeSource = (): string => readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8')

/** Messages built inside the page: the current translations are injected next to the script. */
const PAGE_TEXTS = [
  'La página se desplaza {n}px en horizontal',
  'Se extiende de {from} a {to}px; el viewport mide {width}px',
  'La imagen mide {w}px dentro de un contenedor de {c}px',
  'El texto está truncado',
  'El texto es más ancho que su caja',
  'Tiempo hasta el primer byte',
  'DOM interactivo',
  'Primer pintado con contenido',
  'Carga',
  'DOM grande: {n} elementos',
  '{n} tarea(s) larga(s) de más de 50 ms',
  '{n} recurso(s) de más de 500 kB',
  '{n} imagen(es) sin width y height (salto de diseño)'
]
const helpers = (): string =>
  `const T = ${JSON.stringify(Object.fromEntries(PAGE_TEXTS.map((k) => [k, tr(k)])))}; const tf = (s, v) => (T[s] || s).replace(/\\{(\\w+)\\}/g, (_, k) => (v && v[k] !== undefined ? v[k] : ''))`

const SELECTOR = `const selector = (el) => el.id ? '#' + CSS.escape(el.id) : el.localName + [...el.classList].slice(0, 2).map((c) => '.' + CSS.escape(c)).join('')`

const RESPONSIVE = (): string => `(() => {
  ${helpers()}
  ${SELECTOR}
  const issues = []
  const add = (kind, severity, el, message) => issues.length < 100 && issues.push({ kind, severity, selector: el ? selector(el) : 'html', message })
  const width = document.documentElement.clientWidth
  const extra = document.documentElement.scrollWidth - width
  if (extra > 1) add('horizontal-overflow', 'error', null, tf('La página se desplaza {n}px en horizontal', { n: extra }))
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true
    return false
  }
  for (const el of document.body.querySelectorAll('*')) {
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const style = getComputedStyle(el)
    const parent = el.parentElement.getBoundingClientRect()
    if ((rect.right > width + 1 || rect.left < -1) && !clipped(el) && !(parent.right > width + 1))
      add('outside-viewport', 'error', el, tf('Se extiende de {from} a {to}px; el viewport mide {width}px', { from: Math.round(rect.left), to: Math.round(rect.right), width }))
    if (el.localName === 'img' && parent.width && rect.width > parent.width + 1)
      add('image-overflow', 'warning', el, tf('La imagen mide {w}px dentro de un contenedor de {c}px', { w: Math.round(rect.width), c: Math.round(parent.width) }))
    const hasText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())
    if (hasText && el.clientWidth && el.scrollWidth > el.clientWidth + 1 && !['auto', 'scroll'].includes(style.overflowX))
      add('text-overflow', 'warning', el, style.textOverflow === 'ellipsis' ? tf('El texto está truncado') : tf('El texto es más ancho que su caja'))
  }
  const hidden = [...document.querySelectorAll('[id], nav, header, main, aside, footer, button')]
    .filter((el) => !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden')
    .map(selector)
  return { issues, hidden: [...new Set(hidden)] }
})()`

const UNUSED = `(() => {
  const unused = []
  const walk = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules && !rule.selectorText) walk(rule.cssRules)
      if (!rule.selectorText) continue
      // States such as :hover cannot be observed, so match the element itself.
      const base = rule.selectorText.replace(/::?(hover|focus(-visible|-within)?|active|visited|before|after|placeholder|selection|checked|disabled)\\b/g, '') || '*'
      try { if (!document.querySelector(base)) unused.push(rule.selectorText) } catch {}
    }
  }
  for (const sheet of document.styleSheets) { try { walk(sheet.cssRules) } catch {} }
  return unused.slice(0, 300)
})()`

const PERFORMANCE = (): string => `new Promise((resolve) => {
  ${helpers()}
  let longTasks = 0
  try { new PerformanceObserver((l) => (longTasks += l.getEntries().length)).observe({ type: 'longtask', buffered: true }) } catch {}
  setTimeout(() => {
    const nav = performance.getEntriesByType('navigation')[0]
    const paint = performance.getEntriesByName('first-contentful-paint')[0]
    const timings = nav ? [
      [tf('Tiempo hasta el primer byte'), nav.responseStart], [tf('DOM interactivo'), nav.domInteractive],
      [tf('Primer pintado con contenido'), paint ? paint.startTime : 0], ['DOMContentLoaded', nav.domContentLoadedEventEnd], [tf('Carga'), nav.loadEventEnd]
    ].map(([k, v]) => [k, Math.round(v)]) : []
    const resources = performance.getEntriesByType('resource')
      .map((r) => ({ url: r.name, type: r.initiatorType, duration: Math.round(r.duration), size: r.transferSize }))
      .sort((a, b) => b.duration - a.duration).slice(0, 50)
    const warnings = []
    const nodes = document.getElementsByTagName('*').length
    if (nodes > 1500) warnings.push(tf('DOM grande: {n} elementos', { n: nodes }))
    if (longTasks) warnings.push(tf('{n} tarea(s) larga(s) de más de 50 ms', { n: longTasks }))
    const heavy = resources.filter((r) => r.size > 500000).length
    if (heavy) warnings.push(tf('{n} recurso(s) de más de 500 kB', { n: heavy }))
    const unsized = [...document.images].filter((i) => !i.getAttribute('width') || !i.getAttribute('height')).length
    if (unsized) warnings.push(tf('{n} imagen(es) sin width y height (salto de diseño)', { n: unsized }))
    resolve({ timings, longTasks, resources, warnings })
  }, 100)
})`

const run = <T>(contents: WebContents, code: string): Promise<T> => contents.executeJavaScript(code) as Promise<T>

export const responsiveCheck = async (contents: WebContents): Promise<Issue[]> => (await run<{ issues: Issue[] }>(contents, RESPONSIVE())).issues

export const unusedCss = (contents: WebContents): Promise<string[]> => run(contents, UNUSED)

export const performanceReport = (contents: WebContents): Promise<Performance> => run(contents, PERFORMANCE())

/** Renders the page at each width in turn and reports what breaks where. */
export async function widthSweep(contents: WebContents, widths: number[]): Promise<WidthReport[]> {
  const list = [...new Set(widths.filter((w) => Number.isInteger(w) && w >= 200 && w <= 4000))].slice(0, 30).sort((a, b) => a - b)
  const cdp = contents.debugger
  const reports: WidthReport[] = []
  try {
    for (const width of list) {
      await cdp.sendCommand('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 0, mobile: false })
      // Two frames so resize handlers and layout have run.
      await run(contents, 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
      reports.push({ width, ...(await run<{ issues: Issue[]; hidden: string[] }>(contents, RESPONSIVE())) })
    }
  } finally {
    await cdp.sendCommand('Emulation.clearDeviceMetricsOverride')
  }
  return reports
}

export async function accessibilityCheck(contents: WebContents): Promise<Issue[]> {
  await run(contents, `if (!window.axe) { ${axeSource()} }; true`)
  const violations = await run<{ id: string; impact: string; help: string; nodes: { target: string[] }[] }[]>(
    contents,
    'window.axe.run(document, { resultTypes: ["violations"] }).then((r) => r.violations)'
  )
  return violations.flatMap((v) =>
    v.nodes.slice(0, 20).map((node): Issue => ({
      kind: v.id,
      severity: v.impact === 'critical' || v.impact === 'serious' ? 'error' : 'warning',
      selector: node.target.join(' '),
      message: v.help
    }))
  )
}
