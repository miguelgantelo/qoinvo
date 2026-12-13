/**
 * Script run inside the page: toggles a clean reading view built from the largest <article>/<main>/[role=main]
 * (falling back to <body>). Uses textContent-derived nodes only, so page scripts are never re-run.
 */
export const READER_SCRIPT = `(() => {
  const ID = '__qoinvo_reader__'
  const old = document.getElementById(ID)
  if (old) { old.remove(); document.documentElement.style.overflow = ''; return 'off' }
  const candidates = [...document.querySelectorAll('article, main, [role=main]')]
  const source = candidates.sort((a, b) => b.innerText.length - a.innerText.length)[0] || document.body
  const view = document.createElement('div')
  view.id = ID
  view.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:auto;background:#faf7f2;color:#222'
  const column = document.createElement('div')
  column.style.cssText = 'max-width:42rem;margin:0 auto;padding:3rem 1.25rem;font:20px/1.7 Georgia,serif'
  const title = document.createElement('h1')
  title.textContent = document.title
  title.style.cssText = 'font:700 2rem/1.25 Georgia,serif;margin:0 0 1.5rem'
  column.append(title)
  for (const node of source.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre,img')) {
    if (node.closest('nav,aside,footer,header,form,script,style')) continue
    if (node.tagName === 'IMG') {
      if (!node.src) continue
      const img = document.createElement('img')
      img.src = node.src
      img.alt = node.alt || ''
      img.style.cssText = 'max-width:100%;height:auto;display:block;margin:1rem 0'
      column.append(img)
      continue
    }
    const text = node.innerText.trim()
    if (!text) continue
    const copy = document.createElement(node.tagName.toLowerCase() === 'li' ? 'p' : node.tagName.toLowerCase())
    copy.textContent = node.tagName === 'LI' ? '• ' + text : text
    copy.style.margin = '0 0 1rem'
    column.append(copy)
  }
  view.append(column)
  document.documentElement.style.overflow = 'hidden'
  document.documentElement.append(view)
  return 'on'
})()`
