/** A small picture of the component as it is now, made of its own elements. It needs none of its styles later on. */
const PLAIN: Record<string, string> = {
  display: 'inline', position: 'static', top: 'auto', right: 'auto', bottom: 'auto', left: 'auto', margin: '0px', padding: '0px', 'flex-grow': '0', 'flex-shrink': '1', 'flex-direction': 'row', 'flex-wrap': 'nowrap', 'align-items': 'normal', 'align-self': 'auto', 'justify-content': 'normal', 'place-items': 'normal', gap: 'normal',
  'grid-template-columns': 'none', 'grid-template-rows': 'none', 'grid-area': 'auto', 'background-color': 'rgba(0, 0, 0, 0)', 'background-image': 'none', 'background-size': 'auto', 'background-position': '0% 0%', border: '', 'border-radius': '0px', 'box-shadow': 'none', opacity: '1', visibility: 'visible', transform: 'none', translate: 'none', scale: 'none', rotate: 'none',
  overflow: 'visible', 'z-index': 'auto', 'text-decoration-line': 'none', 'object-fit': 'fill', filter: 'none', 'mask-image': 'none', 'vertical-align': 'baseline',
}
const PASSED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'white-space', 'font-variant-numeric', 'fill', 'stroke']
const MOST = 2000

export function thumb(el: HTMLElement): string | null {
  const all = [el, ...el.querySelectorAll('*')]
  const box = el.getBoundingClientRect()
  if (all.length > MOST || !box.width || !box.height) return null
  const view = el.ownerDocument.defaultView!
  const copy = document.importNode(el, true)
  const twins = [copy, ...copy.querySelectorAll('*')] as HTMLElement[]
  all.forEach((from, i) => {
    const to = twins[i]!
    if (from.closest('svg') && from.tagName.toLowerCase() !== 'svg' && !from.hasAttribute('class')) return
    const style = view.getComputedStyle(from), above = i && from.parentElement ? view.getComputedStyle(from.parentElement) : null
    const form = /^(button|input|textarea|select)$/i.test(from.tagName) // these don't take over what is around them
    let css = `box-sizing:border-box;${form ? 'appearance:none;border:0;padding:0;margin:0;background:none;' : ''}${style.display === 'inline' ? '' : `width:${style.boxSizing === 'border-box' ? style.width : `${(from as HTMLElement).offsetWidth}px`};height:${style.boxSizing === 'border-box' ? style.height : `${(from as HTMLElement).offsetHeight}px`};`}`
    for (const p in PLAIN) { const v = style.getPropertyValue(p); if (v && v !== PLAIN[p] && !(p === 'border' && v.startsWith('0px'))) css += `${p}:${v};` }
    for (const p of PASSED) { const v = style.getPropertyValue(p); if (!above || form || v !== above.getPropertyValue(p)) css += `${p}:${v};` }
    if (!i) css += 'position:relative;inset:auto;margin:0;transform:none;translate:none;'
    if (from instanceof view.HTMLCanvasElement) {
      const picture = document.createElement('img')
      try { picture.src = from.toDataURL('image/webp', 0.7) } catch {}
      picture.setAttribute('style', css)
      return void to.replaceWith(picture)
    }
    for (const { name } of [...to.attributes]) if (!/^(d|viewBox|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|fill.*|stroke.*|points|opacity|src|transform|xmlns|alt)$/.test(name)) to.removeAttribute(name)
    to.setAttribute('style', css)
  })
  copy.querySelectorAll('script,style,iframe').forEach((x) => x.remove())
  return JSON.stringify({ w: Math.round(box.width), h: Math.round(box.height), html: copy.outerHTML })
}
