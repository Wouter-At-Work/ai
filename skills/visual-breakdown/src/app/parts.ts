/** Everything that happens on the real elements: finding the parts, copying them, and trying values before they are saved. */
import { classOf, flat, groupOf, pixels, type Kind, type Manifest, type Part, type Setting, type Tokens, type Value, type Values } from '../manifest'

const CSS: Record<string, string[]> = {
  rounded: ['border-radius'], 'rounded-t': ['border-top-left-radius', 'border-top-right-radius'], 'rounded-b': ['border-bottom-left-radius', 'border-bottom-right-radius'],
  p: ['padding'], px: ['padding-inline'], py: ['padding-block'], pl: ['padding-left'], pr: ['padding-right'], pt: ['padding-top'], pb: ['padding-bottom'], ps: ['padding-inline-start'], pe: ['padding-inline-end'],
  gap: ['gap'], 'gap-x': ['column-gap'], 'gap-y': ['row-gap'], h: ['height'], w: ['width'], size: ['width', 'height'], bg: ['background-color'], border: ['border-color'], shadow: ['box-shadow'],
}

/** A class for all sides, and those for fewer sides that win from it. */
const WINS: Record<string, RegExp> = { rounded: /^rounded-/, p: /^p[xytblrse]$/, px: /^p[lrse]$/, py: /^p[tb]$/, gap: /^gap-/, size: /^[hw]$/ }
const cssOf = ({ utility, kind }: Value) => (utility === 'text' ? [kind === 'ink' ? 'color' : 'font-size'] : CSS[utility!] ?? [])

type Sizes = Record<string, number>
/** Every size in pixels. A pill is any corner from half the height up, so there is no need to go all the way to 9999. */
export const sizesOf = ({ values }: Manifest, from: Values, tokens: Tokens, pill: (value: Value) => number = () => 9999): Sizes =>
  Object.fromEntries(Object.values(values).map((v) => {
    const size = pixels(from[v.id], groupOf(v.kind), tokens)
    return [v.id, v.kind === 'corners' ? Math.min(pill(v), size) : size]
  }))

const nameOf = (id: string) => `--bd-${id}`
/** Says that the variables below don't pass on to other elements, so that the browser only looks at the element itself. */
export function register({ values }: Manifest, page: Document) {
  for (const id in values) try { page.defaultView!.CSS.registerProperty({ name: nameOf(id), syntax: '*', inherits: false }) } catch {} // it already was
}
type Now = { values: Values; sizes: Sizes }
/**
 * The elements with a value: those with its class. While it is saved that class becomes another, so both count. That way
 * a class that is only there in some state, such as a chosen option, needs nothing more.
 */
const having = (value: Value, ...settings: (Setting | undefined)[]) => {
  const classes = value.optional ? [] : [...new Set(settings.filter((s) => s !== undefined && s !== '').map((s) => `.${window.CSS.escape(classOf(value, s!))}`))]
  return classes.length > 1 ? `:is(${classes.join()})` : classes[0] ?? ''
}

/**
 * What differs from the classes, as styles. The classes themselves only exist after saving. The sizes are variables, so
 * that the styles stay the same while a size is on its way: other styles make the browser look at everything again.
 * `vars` says per element what they are at this moment. With `settled` the styles say where it goes by
 * themselves: for when it is there, and for a component that is made again on its way, because a new element has no variables.
 */
export function overrides(manifest: Manifest, now: Now, goal: Sizes, base: Now, tokens: Tokens, settled: boolean) {
  let css = ''
  const vars: Record<string, string> = {}
  const all = Object.values(manifest.values).filter((v) => v.utility)
  const moves = (v: Value) => now.values[v.id] !== base.values[v.id] || Math.abs(now.sizes[v.id]! - base.sizes[v.id]!) > 0.004 || Math.abs(goal[v.id]! - base.sizes[v.id]!) > 0.004
  const moving = new Set(all.filter(moves))
  // `p-3 pl-5`: when 3 changes, 5 still has to win
  for (const v of [...moving]) if (WINS[v.utility!]) for (const w of all) if (WINS[v.utility!]!.test(w.utility!) && w.on.some((id) => v.on.includes(id))) moving.add(w)
  for (const value of [...moving].sort((a, b) => Number(Boolean(WINS[b.utility!])) + Number(b.utility === 'p') - Number(Boolean(WINS[a.utility!])) - Number(a.utility === 'p'))) {
    const setting = now.values[value.id]!
    const to = `:is(${value.on.map((id) => `[data-bd="${id}"]`).join()})${having(value, base.values[value.id], setting)}`
    const token = tokens[groupOf(value.kind)!].find((t) => t.name === setting)
    if (['color', 'shadow'].includes(groupOf(value.kind)!)) {
      for (const property of cssOf(value)) css += `${to}{${property}:${token?.value ?? (setting || 'none')} !important}\n`
      continue
    }
    const name = nameOf(value.id)
    for (const id of value.on) vars[id] = `${vars[id] ?? ''};${name}:${+now.sizes[value.id]!.toFixed(3)}px`
    css += `${to}{${settled ? `${name}:${goal[value.id]}px;` : ''}${cssOf(value).map((p) => `${p}:var(${name}) !important`).join(';')}}\n`
    // the line height that belongs to a size leaves with it
    const line = token?.leading ?? (tokens[groupOf(value.kind)!].find((t) => t.name === base.values[value.id])?.leading && 'inherit')
    if (setting !== base.values[value.id] && line) css += `${to}:not([class*="leading-"]){line-height:${line} !important}\n`
  }
  return { css, vars }
}
/** The style of an element without those. */
export const bare = (el: Element) => (el.getAttribute('style') ?? '').replace(/;?\s*--bd-[^;]*/g, '').trim()

/** What the styles above can change, as the browser sees it now. Only what differs between these settings. */
export function looks({ values }: Manifest, page: Document, was: Values, is: Values) {
  const view = page.defaultView!
  return Object.values(values).filter((v) => v.utility && was[v.id] !== is[v.id]).flatMap((value) => value.on.map((on) => {
    const el = page.querySelector(`[data-bd="${on}"]${having(value, was[value.id], is[value.id])}`)
    if (!el) return ''
    const style = view.getComputedStyle(el)
    // transparent shadows that Tailwind adds don't count
    return [...cssOf(value), ...(value.kind === 'text' ? ['line-height'] : [])].map((p) => style.getPropertyValue(p).replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?/g, '') || 'none').join()
  })).join('|')
}

/** What a list or a switch says about the one that is chosen. */
const CHOSEN = '[aria-selected=true],[aria-checked=true],[aria-current]:not([aria-current=false]),[data-active=true],[data-state=active],[data-state=checked],[data-state=on]'
/** Where every part is on the page now. Of a row of the same ones it is the chosen one, else the first. */
export function locate(root: Part, page: Document) {
  const found = new Map<string, HTMLElement>()
  const find = (part: Part, inside: ParentNode) => {
    let all = [...inside.querySelectorAll<HTMLElement>(`[data-bd="${part.id}"]`)]
    if (!all.length && inside !== page) all = [...page.querySelectorAll<HTMLElement>(`[data-bd="${part.id}"]`)]
    const el = (all.length > 1 && all.find((e) => e.matches(CHOSEN))) || all[0]
    if (el) found.set(part.id, el)
    for (const child of part.parts ?? []) find(child, el ?? page)
  }
  find(root, page)
  return found
}

const INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-transform', 'white-space'] as const
/** What a part gets from the elements around it. */
export const inherited = (el: HTMLElement) => {
  const style = el.ownerDocument.defaultView!.getComputedStyle(el.parentElement!)
  return INHERITED.map((property) => style.getPropertyValue(property))
}
/** The colour it stands on, so that a white thumb can be seen on its grey track. */
export const backdrop = (el: HTMLElement) => {
  const view = el.ownerDocument.defaultView!
  for (let at = el.parentElement; at && at.id !== 'live' && at.tagName !== 'BODY'; at = at.parentElement) {
    const { backgroundColor } = view.getComputedStyle(at)
    if (!/, 0\)$|^transparent$/.test(backgroundColor)) return backgroundColor
  }
  return ''
}
const LOOSE = 'position:relative!important;inset:auto!important;transform:none!important;translate:none!important;'

/** What changed in the page: a node, and whether something was added to it or taken away. Null when it isn't known. */
export type Changes = Map<Node, boolean> | null
type Seen = { around: string[]; box: { width: number; height: number } }

/** A copy of one part that keeps looking like the real one, without ever being made again. */
export class Copy {
  readonly holder = document.createElement('div')
  readonly el: HTMLElement
  private own = new WeakMap<Element, string>()
  private written = new WeakMap<Element, string>()
  private twins = new WeakMap<Node, Node>() // the copy of every real node
  private drawings = new Map<HTMLCanvasElement, HTMLCanvasElement>()
  private vars: Record<string, string> = {}
  private loose = ''
  private inline: boolean
  private around: string[] = []
  private fixed = ''

  constructor(private part: Part, private from: HTMLElement, readonly path: string, seen: Seen, vars: Record<string, string>) {
    this.holder.className = 'bd-copy'
    if (part.zoom) this.holder.style.zoom = String(part.zoom)
    const { position, display } = from.ownerDocument.defaultView!.getComputedStyle(from)
    if (part.crop || position === 'absolute') this.loose = `${LOOSE}display:${display}!important;`
    this.inline = display === 'inline'
    this.el = document.importNode(from, true)
    if (part.edge) this.el.setAttribute('data-bd-edge', '')
    if (part.open) this.el.setAttribute('data-bd-open', '')
    if (part.crop) {
      this.holder.dataset.crop = ''
      Object.assign(this.holder.style, { width: `${part.crop.w}px`, height: `${part.crop.h}px` })
    }
    if (part.outlines)
      for (const child of part.parts ?? [])
        for (const node of this.el.querySelectorAll(`[data-bd="${child.id}"]`)) if (node.parentElement?.closest('[data-bd-outline]') === null) node.setAttribute(child.hideAbove ? 'data-bd-gone' : 'data-bd-outline', '')
    // a list that opens has its own card
    if (!part.open) for (const { id, open } of flat(part)) if (open) for (const node of this.el.querySelectorAll(`[data-bd="${id}"]`)) node.setAttribute('data-bd-gone', '')
    this.holder.append(this.el)
    this.follow(from, seen, vars, null)
  }
  private dress(el: Element) {
    const style = `${this.own.get(el) ?? ''}${el === this.el ? this.fixed : ''}${this.vars[el.getAttribute('data-bd')!] ?? ''}`
    if (this.written.get(el) === style) return
    el.setAttribute('style', style)
    this.written.set(el, style)
  }
  /** Other sizes, right away. */
  give(vars: Record<string, string>) {
    this.vars = vars
    for (const el of [this.el, ...this.el.querySelectorAll('[data-bd]')]) this.dress(el)
  }
  /** Takes over what changed. False when it has become something else. */
  follow(from: HTMLElement, { around, box }: Seen, vars: Record<string, string>, changes: Changes) {
    around.forEach((value, i) => {
      if (this.around[i] !== value) this.holder.style.setProperty(INHERITED[i]!, value)
    })
    this.around = around
    // its own size came from what is around it, which isn't here
    const { crop } = this.part
    const fixed = this.inline ? '' : `width:${+(box.width + 0.02).toFixed(2)}px;${crop ? `height:${box.height}px;margin:${(crop.h - box.height) / 2}px 0 0 ${(crop.w - box.width) / 2}px;` : ''}`
    const resized = fixed !== this.fixed
    this.fixed = fixed
    const all = !changes || from !== this.from
    this.from = from
    if (all) {
      this.vars = vars
      this.drawings.clear()
      if (!this.same(from, this.el, true)) return false
      this.paint()
      return true
    }
    if (vars !== this.vars) this.give(vars)
    else if (resized) this.dress(this.el)
    for (const [node, deep] of changes) {
      const twin = from.contains(node) && this.twins.get(node)
      if (twin && !this.same(node, twin, deep)) return false
    }
    this.paint(changes)
    return true
  }
  /** A drawing doesn't come along with a copy. Whoever draws tells the page about it next to it, so that is when it is taken over. */
  private paint(changes: Changes = null) {
    for (const [from, to] of this.drawings) {
      if (!from.width || !from.height || (changes && ![...changes.keys()].some((node) => from.parentElement!.contains(node)))) continue
      if (to.width !== from.width) to.width = from.width
      if (to.height !== from.height) to.height = from.height
      const pen = to.getContext('2d')!
      pen.globalCompositeOperation = 'copy'
      pen.drawImage(from, 0, 0)
    }
  }
  private same(from: Node, to: Node, deep: boolean): boolean {
    if (from.nodeType !== to.nodeType) return false
    this.twins.set(from, to)
    if (from.nodeType !== Node.ELEMENT_NODE) {
      if (from.nodeValue !== to.nodeValue) to.nodeValue = from.nodeValue
      return true
    }
    if (!this.attributes(from as Element, to as Element)) return false
    if (!deep || (to as Element).hasAttribute('data-bd-gone')) return true
    if (from.childNodes.length !== to.childNodes.length) return false
    for (let a = from.firstChild, b = to.firstChild; a && b; a = a.nextSibling, b = b.nextSibling) if (!this.same(a, b, true)) return false
    return true
  }
  private attributes(from: Element, to: Element) {
    if (from.tagName !== to.tagName) return false
    const drawing = from.tagName === 'CANVAS'
    if (drawing) this.drawings.set(from as HTMLCanvasElement, to as HTMLCanvasElement)
    for (const { name, value } of from.attributes) {
      if (name === 'id' || name === 'style' || (drawing && (name === 'width' || name === 'height'))) continue
      if (to.getAttribute(name) !== value) to.setAttribute(name, value)
    }
    for (const { name } of [...to.attributes]) if (name !== 'style' && !name.startsWith('data-bd-') && !from.hasAttribute(name)) to.removeAttribute(name)
    const main = to === this.el
    if (from.hasAttribute('style') || from.hasAttribute('data-bd') || main) {
      this.own.set(to, `${bare(from)};will-change:auto;${main ? this.loose : ''}`)
      this.dress(to)
    } else if (to.hasAttribute('style')) {
      to.removeAttribute('style')
      this.written.delete(to)
    }
    return true
  }
}

/** Which one it is, so that another option can be told from the same one drawn again. */
export function pathOf(el: Element, top: Element) {
  let path = ''
  for (let at: Element | null = el; at && at !== top; at = at.parentElement) path = `/${[...(at.parentElement?.children ?? [])].indexOf(at)}${path}`
  return path
}

export type Rect = { x: number; y: number; w: number; h: number }
export type Marks = { kind: Kind; areas: Rect[]; clip?: Rect & { r: number }; corners?: Rect & { r: number }; ruler?: Rect; ring?: Rect & { r: number } }

/** Where a value is, seen from the corner of its part and as large as on the canvas. */
export function marksFor(kind: Kind, el: HTMLElement, { zoom = 1, open }: Part): Marks {
  const origin = el.getBoundingClientRect()
  const rect = (node: Element | Range): Rect => {
    const r = node.getBoundingClientRect()
    return { x: (r.x - origin.x) * zoom, y: (r.y - origin.y) * zoom, w: r.width * zoom, h: r.height * zoom }
  }
  const box = rect(el)
  const view = el.ownerDocument.defaultView!
  const style = view.getComputedStyle(el)
  const px = (v: string) => (parseFloat(v) || 0) * zoom
  const [t, r, b, l] = [px(style.paddingTop), px(style.paddingRight), px(style.paddingBottom), px(style.paddingLeft)]
  const { x, y, w, h } = box
  const rounded = { ...box, r: Math.min(px(style.borderTopLeftRadius), w / 2, h / 2) }
  switch (kind) {
    case 'corners': return { kind, areas: [], corners: rounded }
    case 'space': return { kind, clip: rounded, areas: [{ x, y, w, h: t }, { x, y: y + h - b, w, h: b }, { x, y: y + t, w: l, h: h - t - b }, { x: x + w - r, y: y + t, w: r, h: h - t - b }] }
    case 'space-x': return { kind, clip: rounded, areas: [{ x, y, w: l, h }, { x: x + w - r, y, w: r, h }] }
    case 'space-y': return { kind, clip: rounded, areas: [{ x, y, w, h: t }, { x, y: y + h - b, w, h: b }] }
    case 'space-top': return { kind, clip: rounded, areas: [{ x, y, w, h: t }] }
    case 'space-bottom': return { kind, clip: rounded, areas: [{ x, y: y + h - b, w, h: b }] }
    case 'space-left': return { kind, clip: rounded, areas: [{ x, y, w: l, h }] }
    case 'space-right': return { kind, clip: rounded, areas: [{ x: x + w - r, y, w: r, h }] }
    case 'gap': {
      const kids = [...el.children].filter((c) => view.getComputedStyle(c).position !== 'absolute').map((c) => {
        const k = rect(c)
        if (open) { // closed, its rows wait a little lower
          const [dx = '', dy = ''] = view.getComputedStyle(c).translate.split(' ')
          k.x -= px(dx)
          k.y -= px(dy)
        }
        return k
      })
      return { kind, areas: kids.slice(1).map((k, i) => {
        const before = kids[i]!, end = before.y + before.h
        // below each other, or beside each other
        return k.y >= end - 0.5 ? { x, y: end, w, h: k.y - end } : { x: before.x + before.w, y, w: k.x - before.x - before.w, h }
      }) }
    }
    case 'height': case 'width': return { kind, areas: [], ruler: box }
    case 'text': {
      const range = el.ownerDocument.createRange()
      range.selectNodeContents(el)
      return { kind, areas: el.children.length ? [] : [rect(range)] }
    }
    case 'fill': case 'shadow': case 'line': return { kind, areas: [], ring: rounded }
    default: return { kind, areas: [] }
  }
}

/** The same as a drawing. */
export function draw({ kind, areas, clip, corners: c, ring, ruler }: Marks) {
  const n = (v: number) => +v.toFixed(2)
  const at = (r: Rect) => `x="${n(r.x)}" y="${n(r.y)}" width="${n(Math.max(0, r.w))}" height="${n(Math.max(0, r.h))}"`
  const path = (d: string) => `<path d="${d}"/>`
  let svg = '<pattern id="bd-hatch" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="1" height="3"/></pattern>'
  if (clip) svg += `<clipPath id="bd-clip"><rect ${at(clip)} rx="${n(clip.r)}"/></clipPath>`
  svg += `<g${clip ? ' clip-path="url(#bd-clip)"' : ''}>${areas.map((a) => `<rect class="bd-tint" ${at(a)}/><rect fill="url(#bd-hatch)" ${at(a)}/>`).join('')}</g>`
  if (c) {
    const more = Math.min(3, c.h / 2 - c.r)
    for (const [x, y, sx, sy] of [[c.x, c.y, 1, 1], [c.x + c.w, c.y, -1, 1], [c.x + c.w, c.y + c.h, -1, -1], [c.x, c.y + c.h, 1, -1]] as const)
      svg += path(`M${n(x)} ${n(y + sy * (c.r + more))}V${n(y + sy * c.r)}Q${n(x)} ${n(y)} ${n(x + sx * c.r)} ${n(y)}H${n(x + sx * (c.r + more))}`)
  }
  if (ring) svg += `<rect class="bd-around" ${at({ x: ring.x - 1.5, y: ring.y - 1.5, w: ring.w + 3, h: ring.h + 3 })} rx="${n(ring.r + 1.5)}"/>`
  if (ruler) {
    const { x, y, w, h } = ruler
    svg += path(kind === 'width' ? `M${n(x)} ${n(y - 11)}v6M${n(x + w)} ${n(y - 11)}v6M${n(x)} ${n(y - 8)}h${n(w)}` : `M${n(x - 11)} ${n(y)}h6M${n(x - 11)} ${n(y + h)}h6M${n(x - 8)} ${n(y)}v${n(h)}`)
  }
  return svg
}
