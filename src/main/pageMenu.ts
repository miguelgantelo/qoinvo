import { clipboard, Menu, type ContextMenuParams, type MenuItemConstructorOptions, type WebContents } from 'electron'
import { tr } from '../shared/i18n'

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
export interface PageActions {
  open: (url: string) => void
  openPrivate: (url: string) => void
  /** URL of a search for this text with the chosen engine. */
  searchUrl: (text: string) => string
}

const shorten = (text: string): string => (text.length > 30 ? `${text.slice(0, 30)}…` : text)

export function pageMenu(contents: WebContents, params: ContextMenuParams, actions: PageActions): void {
  const link = /^https?:/.test(params.linkURL) ? params.linkURL : ''
  const history = contents.navigationHistory
  const selection = params.selectionText.trim().replace(/\s+/g, ' ')
  const items: MenuItemConstructorOptions[] = [
    ...(params.misspelledWord
      ? [
          ...params.dictionarySuggestions.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })),
          { label: tr('Añadir al diccionario'), click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
          separator
        ]
      : []),
    ...(link
      ? [
          { label: tr('Abrir enlace en una pestaña nueva'), click: () => actions.open(link) },
          { label: tr('Abrir enlace en una pestaña privada'), click: () => actions.openPrivate(link) },
          { label: tr('Guardar enlace como…'), click: () => contents.downloadURL(link) },
          { label: tr('Copiar dirección del enlace'), click: () => clipboard.writeText(link) },
          separator
        ]
      : []),
    ...(params.mediaType === 'image'
      ? [
          { label: tr('Guardar imagen como…'), click: () => contents.downloadURL(params.srcURL) },
          { label: tr('Copiar imagen'), click: () => contents.copyImageAt(params.x, params.y) },
          { label: tr('Copiar dirección de la imagen'), click: () => clipboard.writeText(params.srcURL) },
          separator
        ]
      : []),
    ...(params.mediaType === 'video'
      ? [
          {
            label: tr('Imagen en imagen'),
            // Runs as a user gesture. ponytail: only videos of the top frame; iframed players need frame targeting.
            click: () => void contents.executeJavaScript(`document.elementFromPoint(${params.x}, ${params.y})?.closest('video')?.requestPictureInPicture()`, true).catch(() => {})
          },
          separator
        ]
      : []),
    ...(params.isEditable
      ? [
          { role: 'undo' as const, label: tr('Deshacer') },
          { role: 'redo' as const, label: tr('Rehacer') },
          separator,
          role('cut', 'Cortar'),
          role('copy', 'Copiar'),
          role('paste', 'Pegar'),
          role('selectAll', 'Seleccionar todo'),
          separator
        ]
      : selection
        ? [role('copy', 'Copiar'), { label: tr('Buscar «{text}»', { text: shorten(selection) }), click: () => actions.open(actions.searchUrl(selection)) }, separator]
        : []),
    { label: tr('Atrás'), enabled: history.canGoBack(), click: () => history.goBack() },
    { label: tr('Adelante'), enabled: history.canGoForward(), click: () => history.goForward() },
    { label: tr('Recargar'), click: () => contents.reload() },
    separator,
    { label: tr('Imprimir'), click: () => contents.print() },
    { label: tr('Inspeccionar elemento'), click: () => contents.inspectElement(params.x, params.y) }
  ]
  Menu.buildFromTemplate(items).popup()
}
