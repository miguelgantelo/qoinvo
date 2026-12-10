import { clipboard, Menu, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron'

const separator: MenuItemConstructorOptions = { type: 'separator' }
const role = (r: 'cut' | 'copy' | 'paste' | 'selectAll', label: string): MenuItemConstructorOptions => ({ role: r, label })

/** Right-click menu of the interface itself (address bar, text fields): only editing actions. */
export function fieldMenu(params: ContextMenuParams): void {
  if (!params.isEditable && !params.selectionText) return
  const items = params.isEditable
    ? [role('cut', 'Cortar'), role('copy', 'Copiar'), role('paste', 'Pegar'), separator, role('selectAll', 'Seleccionar todo')]
    : [role('copy', 'Copiar')]
  Menu.buildFromTemplate(items).popup()
}

/** Right-click menu of a page view: the basics every browser offers. */
export function pageMenu(contents: WebContents, params: ContextMenuParams, openTab: (url: string) => void): void {
  const link = /^https?:/.test(params.linkURL) ? params.linkURL : ''
  const history = contents.navigationHistory
  const items: MenuItemConstructorOptions[] = [
    ...(link
      ? [
          { label: 'Abrir enlace en una pestaña nueva', click: () => openTab(link) },
          { label: 'Copiar dirección del enlace', click: () => clipboard.writeText(link) },
          separator
        ]
      : []),
    ...(params.mediaType === 'image'
      ? [
          { label: 'Copiar imagen', click: () => contents.copyImageAt(params.x, params.y) },
          { label: 'Copiar dirección de la imagen', click: () => clipboard.writeText(params.srcURL) },
          separator
        ]
      : []),
    ...(params.isEditable
      ? [
          role('cut', 'Cortar'),
          role('copy', 'Copiar'),
          role('paste', 'Pegar'),
          role('selectAll', 'Seleccionar todo'),
          separator
        ]
      : params.selectionText
        ? [role('copy', 'Copiar'), separator]
        : []),
    { label: 'Atrás', enabled: history.canGoBack(), click: () => history.goBack() },
    { label: 'Adelante', enabled: history.canGoForward(), click: () => history.goForward() },
    { label: 'Recargar', click: () => contents.reload() },
    separator,
    { label: 'Inspeccionar elemento', click: () => contents.inspectElement(params.x, params.y) }
  ]
  Menu.buildFromTemplate(items).popup()
}
