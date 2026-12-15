import type { WebContents } from 'electron'
import type { SheetSource } from '../shared/services'
import { loadCssMap, type CssMap } from './sourcemap'
import { cascade, toTree, type CdpMatched, type Details, type InspectEvent, type InspectRequest, type TreeNode } from '../shared/inspect'
import { tr } from '../shared/i18n'

const HIGHLIGHT = {
  showInfo: true,
  showAccessibilityInfo: true,
  contentColor: { r: 111, g: 168, b: 220, a: 0.55 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
  borderColor: { r: 255, g: 229, b: 153, a: 0.7 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.55 }
}
const SET_STYLE = `function (property, value) {
  const priority = this.style.getPropertyPriority(property)
  const before = this.style.getPropertyValue(property) + (priority ? ' !important' : '')
  if (!value) this.style.removeProperty(property)
  else this.style.setProperty(property, value.replace(/\\s*!important$/, ''), /!important$/.test(value) ? 'important' : '')
  return before
}`
const SET_CLASSES = `function (value) {
  const before = this.getAttribute('class') || ''
  if (value !== undefined) { if (value.trim()) this.setAttribute('class', value); else this.removeAttribute('class') }
  return before
}`
const SELECTOR = `function () {
  const parts = []
  for (let el = this; el && el.nodeType === 1; el = el.parentElement) {
    if (el.id) { parts.unshift('#' + CSS.escape(el.id)); break }
    let part = el.localName + [...el.classList].map((c) => '.' + CSS.escape(c)).join('')
    const twins = el.parentElement ? [...el.parentElement.children].filter((c) => c.matches(part)) : []
    if (twins.length > 1) part += ':nth-child(' + ([...el.parentElement.children].indexOf(el) + 1) + ')'
    parts.unshift(part)
    if (el.localName === 'body') break
  }
  return parts.join(' > ')
}`
const MUTATIONS = new Set(['DOM.childNodeInserted', 'DOM.childNodeRemoved', 'DOM.attributeModified', 'DOM.attributeRemoved', 'DOM.characterDataModified'])
const MUTATION_DELAY_MS = 300
const LINE = { r: 124, g: 92, b: 255, a: 1 }
const FLEX = { containerBorder: { color: LINE }, itemSeparator: { color: LINE, pattern: 'dashed' } }
const GRID = { gridBorderColor: LINE, rowLineColor: LINE, columnLineColor: LINE, showLineNames: true, showPositiveLineNumbers: true }

/** DOM and CSS inspection of one page at a time, over the DevTools protocol. */
export class Inspector {
  private target: WebContents | null = null
  private sheets = new Map<string, { name: string; url: string; owner?: number; map?: CssMap | null }>()
  private overlays = { flex: new Set<number>(), grid: new Set<number>() }
  private dispose = (): void => {}
  private mutation: ReturnType<typeof setTimeout> | undefined

  constructor(private readonly emit: (event: InspectEvent) => void) {}

  async handle(request: InspectRequest, resolve: (deviceId: string | null) => WebContents | undefined): Promise<unknown> {
    switch (request.type) {
      case 'open': return this.open(resolve(request.deviceId))
      case 'close': return this.close()
      case 'tree': return this.tree()
      case 'details': return this.details(request.id)
      case 'highlight': return this.highlight(request.id)
      case 'pick': return this.send('Overlay.setInspectMode', { mode: request.on ? 'searchForNode' : 'none', highlightConfig: HIGHLIGHT })
      case 'style': return this.call(request.id, SET_STYLE, request.property, request.value)
      case 'selector': return this.call(request.id, SELECTOR)
      case 'classes': return this.call(request.id, SET_CLASSES, ...(request.value === undefined ? [] : [request.value]))
      case 'html': return (await this.send('DOM.getOuterHTML', { backendNodeId: request.id })).outerHTML
      case 'source': return this.source(request.sheet)
      case 'overlay': {
        const set = this.overlays[request.kind]
        if (request.on) set.add(request.id)
        else set.delete(request.id)
        return this.drawOverlays()
      }
    }
  }

  private async open(target: WebContents | undefined): Promise<boolean> {
    await this.close()
    if (!target) return false
    this.target = target
    const cdp = target.debugger
    if (!cdp.isAttached()) cdp.attach()

    const onMessage = (_e: unknown, method: string, params: any): void => {
      if (method === 'CSS.styleSheetAdded') {
        const { styleSheetId, sourceURL, isInline, ownerNode, sourceMapURL } = params.header
        const name = sourceURL.split(/[?#]/)[0].split('/').pop() || 'document'
        const sheet = { name: isInline ? `<style> in ${name}` : name, url: sourceURL, owner: ownerNode } as { name: string; url: string; owner?: number; map?: CssMap | null }
        this.sheets.set(styleSheetId, sheet)
        // Compiled CSS (Sass, PostCSS…) names its original files in a source map; read it so rules point at them.
        if (sourceMapURL) void loadCssMap(sourceURL || target.getURL(), sourceMapURL, async (url) => (await target.session.fetch(url)).text()).then((map) => (sheet.map = map))
      }
      if (method === 'Overlay.inspectNodeRequested') this.emit({ type: 'picked', id: params.backendNodeId })
      if (MUTATIONS.has(method) && !(method.startsWith('DOM.attribute') && params.name === 'style')) {
        // One event per burst; inline style changes are skipped because animations and this panel's own edits make them constant.
        clearTimeout(this.mutation)
        this.mutation = setTimeout(() => this.emit({ type: 'mutated' }), MUTATION_DELAY_MS)
      }
      if (method === 'DOM.documentUpdated') {
        this.overlays.flex.clear()
        this.overlays.grid.clear()
        this.emit({ type: 'changed' })
      }
    }
    const onLoad = (): void => this.emit({ type: 'changed' })
    const onDestroyed = (): void => {
      this.target = null
    }
    cdp.on('message', onMessage)
    target.on('did-finish-load', onLoad)
    target.once('destroyed', onDestroyed)
    this.dispose = () => {
      clearTimeout(this.mutation)
      cdp.removeListener('message', onMessage)
      target.removeListener('did-finish-load', onLoad)
      target.removeListener('destroyed', onDestroyed)
    }

    for (const domain of ['DOM', 'CSS', 'Overlay']) await this.send(`${domain}.enable`)
    return true
  }

  private async close(): Promise<void> {
    if (!this.target) return
    this.dispose()
    // Disabling also removes highlights and overlays from the page.
    for (const domain of ['Overlay', 'CSS', 'DOM']) await this.send(`${domain}.disable`).catch(() => {})
    this.target = null
    this.sheets.clear()
    this.overlays.flex.clear()
    this.overlays.grid.clear()
  }

  private async send(method: string, params?: object): Promise<any> {
    if (!this.target || this.target.isDestroyed()) throw new Error(tr('No hay ninguna página en inspección'))
    return this.target.debugger.sendCommand(method, params)
  }

  // ponytail: whole tree at once; request children lazily if huge pages feel slow.
  private async tree(): Promise<TreeNode[]> {
    const { root } = await this.send('DOM.getDocument', { depth: -1 })
    return toTree(root)
  }

  private async nodeId(backendNodeId: number): Promise<number> {
    const { nodeIds } = await this.send('DOM.pushNodesByBackendIdsToFrontend', { backendNodeIds: [backendNodeId] })
    return nodeIds[0]
  }

  private async details(id: number): Promise<Details> {
    const nodeId = await this.nodeId(id)
    const matched: CdpMatched = await this.send('CSS.getMatchedStylesForNode', { nodeId })
    const { computedStyle } = await this.send('CSS.getComputedStyleForNode', { nodeId })
    // Nodes that are not rendered (display: none, <head>) have no box.
    const box = await this.send('DOM.getBoxModel', { nodeId }).then(
      ({ model }) => ({ x: model.border[0], y: model.border[1], width: model.width, height: model.height }),
      () => null
    )
    return {
      rules: cascade(matched, (sheet) => this.sheets.get(sheet)?.name ?? '', (sheet, line, column) => this.sheets.get(sheet)?.map?.find(line, column)),
      computed: computedStyle.map((p: { name: string; value: string }) => [p.name, p.value]),
      box
    }
  }

  private async call(id: number, functionDeclaration: string, ...args: string[]): Promise<unknown> {
    const { object } = await this.send('DOM.resolveNode', { backendNodeId: id })
    const { result } = await this.send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      functionDeclaration,
      arguments: args.map((value) => ({ value })),
      returnByValue: true
    })
    return result.value
  }

  private async source(id: string): Promise<SheetSource> {
    const sheet = this.sheets.get(id)
    if (!sheet) throw new Error(tr('La hoja de estilos ya no existe; actualiza el inspector'))
    let viteFile = ''
    if (sheet.owner) {
      const { node } = await this.send('DOM.describeNode', { backendNodeId: sheet.owner })
      const at = (node.attributes ?? []).indexOf('data-vite-dev-id')
      if (at >= 0) viteFile = node.attributes[at + 1]
    }
    return { url: sheet.url, viteFile }
  }

  private async highlight(id: number | null): Promise<void> {
    if (id === null) await this.send('Overlay.hideHighlight')
    else await this.send('Overlay.highlightNode', { highlightConfig: HIGHLIGHT, backendNodeId: id })
  }

  private async drawOverlays(): Promise<void> {
    const configs = async (ids: Set<number>, key: string, config: object) =>
      Promise.all([...ids].map(async (id) => ({ nodeId: await this.nodeId(id), [key]: config })))
    await this.send('Overlay.setShowFlexOverlays', {
      flexNodeHighlightConfigs: await configs(this.overlays.flex, 'flexContainerHighlightConfig', FLEX)
    })
    await this.send('Overlay.setShowGridOverlays', {
      gridNodeHighlightConfigs: await configs(this.overlays.grid, 'gridHighlightConfig', GRID)
    })
  }
}
