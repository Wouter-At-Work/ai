/**
 * Everything on the canvas that moves: the values on their way to a new size, the cards that grow with them, the lines
 * between them, the ring around the chosen one. One loop does all of it, so nothing runs ahead of or behind the rest.
 */
import { flat, groupOf, type Kind, type Manifest, type Part, type Tokens, type Value, type Values } from '../manifest'
import { layout, type Box, type Size } from './layout'
import { backdrop, bare, Copy, draw, inherited, locate, looks, marksFor, overrides, pathOf, register, sizesOf, type Changes, type Marks } from './parts'
import { spring, step, still, type Spring } from './spring'

export const FRAME = { w: 1280, h: 800 } // the page the component lives in
export const ROOM = 24 // around a part in its card
const EDGE = 4 // of a card around its panel
const px = (n: number) => `${+n.toFixed(3)}px`
const NUMBER = /-?\d*\.?\d+/g

type Pose = { text: string; between: string[]; numbers: Spring[] }
type Panel = { natural?: Size; off: { w: Spring; h: Spring }; shown: Size }

export class Stage {
  readonly els = { place: new Map<string, HTMLElement>(), panel: new Map<string, HTMLElement>(), caption: new Map<string, HTMLElement>(), line: new Map<string, SVGGElement>(), marks: new Map<string, SVGSVGElement>() }
  ring: HTMLElement | null = null
  spot: HTMLElement | null = null
  /** Around all cards, as they will be once everything has come to rest. */
  bounds = { left: 0, right: 0, top: 0, bottom: 0 }
  /** And every card by itself. */
  goals: Record<string, Box> = {}
  live: Size | null = null
  /** The component got another size, and has it now. */
  onLive: () => void = () => {}
  /** Everything has come to rest. */
  onRest: () => void = () => {}
  /** There is something on the page that no part stands for yet. */
  onNew: () => void = () => {}
  /** While a number is dragged everything follows closer. */
  held = false
  /** The parts are on show. The copies wait while they aren't. */
  open = false

  private manifest: Manifest = { root: { id: '', name: '', file: '', tag: { text: '' }, values: [] }, values: {} }
  private parts: Part[] = []
  private known = new Set<string>() // every element that was looked at to make those
  private grown = true // elements were added to the page since then
  private found = new Map<string, HTMLElement>()
  private frame: HTMLIFrameElement | null = null
  private tokens: Tokens | null = null
  private values: Values = {}
  private painted: Values | null = null // what the classes in the page say
  private sizes = new Map<string, Spring>()
  private pose: Pose[] | null = null
  private copies = new Map<string, Copy>()
  private panels = new Map<string, Panel>()
  private boxes: Record<string, Box> = {}
  private flowing = false
  private busy = 0 // until then the colours are on their way
  private loop = 0
  private last = 0
  private wait = 0
  private observer: MutationObserver | null = null
  private changes: Changes = null // in the page since the copies were last looked at
  private chosen: string | null = null
  private pointed: string | null = null
  private aimed: HTMLElement | null = null
  private looking: Kind | null = null
  private around: { from: Box; go: Spring } | null = null
  private marked: { id: string; kind: Kind } | null = null
  private words = new Map<string, Size>() // the names under the cards
  private paths = new Map<string, string>()
  private drawn = ''
  private inside = new Map<string, Size>() // the size of every part
  private marks: Marks | null = null // where the value is that is being changed
  private vars: Record<string, string> = {}
  private told: Size = { w: 0, h: 0 }

  /** Other parts, because the page or the code became something else. */
  use(manifest: Manifest, disk: Values, known: Set<string>) {
    const first = !this.parts.length
    this.manifest = manifest
    this.parts = flat(manifest.root)
    this.known = known
    this.painted = first ? disk : { ...disk, ...Object.fromEntries(Object.entries(this.painted ?? {}).filter(([id]) => id in disk)) }
    const ids = new Set(this.parts.map((p) => p.id))
    for (const map of [this.copies, this.panels, this.words, this.inside, this.paths] as Map<string, unknown>[]) for (const id of map.keys()) if (!ids.has(id)) map.delete(id)
    this.paths.clear()
    for (const page of [this.frame?.contentDocument, document]) if (page) register(manifest, page)
    this.changes = null
    this.touch()
  }
  /** These values say something else than before: they start from what the code says. */
  forget(ids: string[], disk: Values) {
    for (const id of ids) {
      if (this.painted && id in disk) this.painted[id] = disk[id]!
      this.sizes.delete(id)
      delete this.values[id]
    }
  }

  private page() {
    const page = this.frame?.contentDocument
    return this.parts.length && page?.querySelector(`[data-bd="${this.manifest.root.id}"]`) ? page : null
  }
  connect(frame: HTMLIFrameElement) {
    this.frame = frame
    const page = frame.contentDocument!
    register(this.manifest, page)
    this.grown = true
    this.observer?.disconnect()
    this.observer = new MutationObserver((records) => { this.note(records); this.touch() })
    this.observer.observe(page.body, { subtree: true, childList: true, attributes: true, characterData: true })
    page.addEventListener('transitionrun', () => this.color(400))
    // on its way to the component: it has to be itself again before it can be used
    page.addEventListener('pointerover', () => this.flowing && this.arrive())
    this.changes = null
    void page.fonts.ready.then(this.touch)
    void document.fonts.ready.then(() => { this.words.clear(); this.touch() })
    this.touch()
  }
  dispose() {
    cancelAnimationFrame(this.loop)
    clearTimeout(this.wait)
    this.observer?.disconnect()
  }
  private note(records: MutationRecord[]) {
    for (const { target, type, addedNodes } of records) {
      if (addedNodes.length) this.grown = true
      this.changes?.set(target, type === 'childList' || this.changes.get(target) === true)
    }
  }
  /** Something changed: look again in the next frame. */
  touch = () => {
    if (this.loop) return
    this.last = performance.now()
    this.loop = requestAnimationFrame(this.tick)
  }
  /** Colours are changing for this long: keep the copies the same. */
  color(ms: number) {
    this.busy = Math.max(this.busy, performance.now() + ms)
    this.touch()
  }

  /** Rounder than this makes no difference to the parts that have these corners. */
  private pill = (value: Value) =>
    Math.max(...value.on.map((id) => (this.inside.get(id)?.h ?? 144) / (this.parts.find((p) => p.id === id)?.zoom ?? 1) / 2)) + 8
  /** Whether the component is made again to let it measure itself. */
  private remade = () => Boolean(this.frame!.contentWindow!.startOver)
  /** Other values. The sizes flow to them. */
  set(values: Values, tokens: Tokens) {
    const before = this.values
    this.values = values
    this.tokens = tokens
    this.painted ??= values
    const goal = sizesOf(this.manifest, values, tokens, this.pill)
    const page = this.page()
    const sized = Object.values(this.manifest.values).filter((v) => groupOf(v.kind))
    const other = sized.filter((v) => before[v.id] !== values[v.id])
    if (!page || !Object.keys(before).length || !other.length) {
      for (const [id, x] of Object.entries(goal)) this.sizes.set(id, spring(x))
      if (page) this.write()
      return this.touch()
    }
    const els = this.els$(page)
    const recolored = other.some((v) => ['color', 'shadow'].includes(groupOf(v.kind)!)) && !still()
    const colors = !recolored ? [] : els.map((el) => { const s = page.defaultView!.getComputedStyle(el); return { backgroundColor: s.backgroundColor, color: s.color, boxShadow: s.boxShadow } })
    if (other.some((v) => this.sizes.get(v.id)?.to !== goal[v.id])) {
      // Let the component work out by itself how it wants to be, and only then go there from how it looks now
      const now = els.map(bare)
      const speeds = this.pose
      for (const [id, x] of Object.entries(goal)) {
        const s = this.sizes.get(id)
        if (s) s.to = x
        else this.sizes.set(id, spring(x))
      }
      this.write({ goal: true })
      if (this.remade()) this.again(page)
      else for (const el of els) this.give(el, bare(el))
      const then = this.els$(page).map(bare)
      this.found = locate(this.manifest.root, page)
      this.measure()
      const { bounds, boxes } = layout(this.manifest.root, Object.fromEntries(this.parts.map((part) => [part.id, this.card(part, this.natural(part))])))
      this.bounds = bounds
      this.goals = boxes
      this.pose = then.map((text, i) => {
        const to = text.match(NUMBER) ?? [], from = (now[i] ?? '').match(NUMBER) ?? []
        const fits = to.length === from.length && text.replace(NUMBER, '#') === (now[i] ?? '').replace(NUMBER, '#')
        return { text, between: text.split(NUMBER), numbers: to.map((n, k) => ({ x: Number(fits ? from[k] : n), to: Number(n), v: fits ? speeds?.[i]?.numbers[k]?.v ?? 0 : 0 })) }
      })
      this.flowing = true
      if (still()) return this.arrive()
      this.write()
      this.strike()
    } else this.write()
    if (recolored) {
      this.els$(page).forEach((el, i) => colors[i] && el.animate([colors[i], {}], { duration: 200, easing: 'ease-out' }))
      this.color(240)
    }
    this.touch()
  }
  /** These values are in the code now. Waits until the page has them too, so nothing jumps back in between. */
  rebase(disk: Values) {
    clearTimeout(this.wait)
    const start = performance.now()
    const check = () => {
      const page = this.page()
      const late = performance.now() - start > 5000
      if (page && !this.flowing && performance.now() > this.busy) {
        const from = this.painted ?? disk
        const see = () => `${looks(this.manifest, page, from, disk)}~${looks(this.manifest, document, from, disk)}`
        const hold = [page, document].map((d) => Object.assign(d.createElement('style'), { textContent: '*{transition:none !important}' }))
        page.head.append(hold[0]!)
        document.head.append(hold[1]!)
        const before = see(), was = this.painted
        this.painted = disk
        this.write()
        const same = see() === before
        if (!same && !late) {
          this.painted = was
          this.write()
          see()
        }
        hold.forEach((s) => s.remove())
        if (same || late) return this.touch()
      }
      this.wait = window.setTimeout(check, 60)
    }
    check()
  }
  choose(id: string | null) {
    const from = this.around && this.chosen ? this.ringBox() : null
    this.chosen = id
    if (id) {
      this.around = { from: from ?? { ...this.boxes[id]! }, go: { x: from ? 0 : 1, v: 0, to: 1 } }
      if (still()) this.around.go.x = 1
    }
    this.ring?.toggleAttribute('data-on', Boolean(id))
    this.touch()
  }
  point(id: string | null) {
    this.pointed = id
    this.touch()
  }
  look(kind: Kind | null) {
    this.looking = kind
    this.touch()
  }

  /** Another element than that of a part, to put the frame around. */
  aimAt(el: HTMLElement | null) {
    if (this.aimed === el) return
    this.aimed = el
    this.touch()
  }
  /** Where a point of a real element is on the canvas. */
  whereIs(el: Element, x: number, y: number) {
    const root = this.boxes[this.manifest.root.id], panel = this.panels.get(this.manifest.root.id)
    const b = el.getBoundingClientRect()
    if (!root || !panel || (!b.width && !b.height)) return null
    return { x: root.x + EDGE + panel.shown.w / 2 + b.x + b.width * x - FRAME.w / 2, y: root.y + EDGE + panel.shown.h / 2 + b.y + b.height * y - FRAME.h / 2 }
  }
  /** The real element of a part, and its card. */
  elementOf = (id: string) => this.found.get(id)
  cardOf = (id: string) => (this.open ? this.boxes[id] : undefined)

  private els$(page: Document) {
    return [...page.querySelectorAll<HTMLElement>('[data-bd]')]
  }
  /** Lets the component measure itself again. */
  private again(page: Document) {
    this.frame!.contentWindow!.startOver?.()
    this.found = locate(this.manifest.root, page)
  }
  /** Puts the values on the real component, and on the copies unless those are about to be brought up to date anyway. */
  private write({ goal = false, copies = true } = {}) {
    if (!this.tokens || !this.painted) return
    const page = this.frame!.contentDocument!
    const of = (values: Values) => ({ values, sizes: sizesOf(this.manifest, values, this.tokens!) })
    const moving = (at: 'x' | 'to') => Object.fromEntries([...this.sizes].map(([id, s]) => [id, s[at]]))
    const now = this.flowing || goal ? { values: this.values, sizes: moving(goal ? 'to' : 'x') } : of(this.values)
    const { css, vars } = overrides(this.manifest, now, this.flowing ? moving('to') : now.sizes, of(this.painted), this.tokens, this.remade() || !(this.flowing || goal))
    this.vars = vars
    if (copies) for (const copy of this.copies.values()) copy.give(vars)
    for (const doc of [page, document]) {
      let style = doc.getElementById('bd-try')
      if (!style) {
        style = Object.assign(doc.createElement('style'), { id: 'bd-try' })
        doc.head.append(style)
      }
      if (style.textContent !== css) style.textContent = css
    }
  }
  /** Puts the real elements in the pose of this moment. */
  private strike() {
    const page = this.page()
    if (!page || !this.pose) return
    this.els$(page).forEach((el, i) => {
      const p = this.pose![i]
      this.give(el, p?.between.map((t, k) => t + (p.numbers[k] ? +p.numbers[k].x.toFixed(3) : '')).join('') ?? '')
    })
  }
  private give(el: HTMLElement, own: string) {
    const style = own + (this.vars[el.dataset.bd!] ?? '')
    if (style !== (el.getAttribute('style') ?? '')) el.setAttribute('style', style)
  }
  /** At the new sizes: from here on the component is on its own again. */
  private arrive() {
    const page = this.page()
    this.flowing = false
    this.pose = null
    for (const s of this.sizes.values()) Object.assign(s, { x: s.to, v: 0 })
    if (page) for (const el of this.els$(page)) if (el.hasAttribute('style')) el.setAttribute('style', bare(el))
    this.write()
    if (page && this.remade()) this.again(page)
    this.touch()
  }

  private tick = (time: number) => {
    this.loop = 0
    const page = this.page()
    if (this.grown && !this.flowing && this.frame?.contentDocument) {
      this.grown = false
      if (this.els$(this.frame.contentDocument).some((el) => !this.known.has(el.dataset.bd!))) this.onNew()
    }
    if (!page) return
    const dt = Math.min(0.032, Math.max(0.001, (time - this.last) / 1000))
    this.last = time
    let busy = performance.now() < this.busy
    if (this.flowing) {
      const pull = this.held ? 34 : 19
      let going = false
      for (const s of this.sizes.values()) going = step(s, pull, dt) || going
      for (const p of this.pose ?? []) for (const n of p.numbers) going = step(n, pull, dt) || going
      if (going) {
        this.write({ copies: false })
        this.strike()
        busy = true
      } else this.arrive()
    }
    this.follow(page)
    for (const p of this.panels.values()) {
      busy = step(p.off.w, 17, dt, 0.05) || busy
      busy = step(p.off.h, 17, dt, 0.05) || busy
    }
    if (this.around) busy = step(this.around.go, 17, dt, 0.0005) || busy
    this.place()
    for (const { off } of this.panels.values()) busy ||= off.w.x !== 0 || off.h.x !== 0 // a leap may just have been found
    if (busy && !this.loop) this.loop = requestAnimationFrame(this.tick)
    if (!busy && !this.held) this.onRest()
  }

  /** Keeps the copies the same as the real parts. Another option in its place fades over into it. */
  private follow(page: Document) {
    this.found = locate(this.manifest.root, page)
    const top = this.found.get(this.manifest.root.id)!
    // Reading after writing makes the browser work everything out again. So all reading comes first.
    const real = this.parts.filter((part) => part !== this.manifest.root).map((part) => {
      const el = this.found.get(part.id)
      return { part, el, path: el ? pathOf(el, top) : '', behind: el && backdrop(el), seen: el && { around: inherited(el), box: el.getBoundingClientRect() } }
    })
    this.measure()
    this.marks = null
    const chosen = this.parts.find((part) => part.id === this.chosen)
    const marked = chosen && this.looking && this.found.get(chosen.id)
    if (marked) this.marks = marksFor(this.looking!, marked, chosen)
    this.aim(page)
    if (!this.open && this.copies.size) return
    this.note(this.observer?.takeRecords() ?? [])
    const changes = this.changes
    this.changes = new Map()
    for (const { part, el, path, seen, behind } of real) {
      const panel = this.els.panel.get(part.id)
      if (!panel) continue
      const old = this.copies.get(part.id)
      if (!el || !seen) continue // gone from the page for now: the card keeps what it was
      if (panel.style.background !== behind) panel.style.background = behind ?? ''
      if (old?.path === path && old.follow(el, seen, this.vars, changes)) continue
      const next = new Copy(part, el, path, seen, this.vars)
      this.copies.set(part.id, next)
      panel.prepend(next.holder)
      if (!old) continue
      if (old.path === path || still() || part.outlines) old.holder.remove()
      else {
        next.holder.animate([{ opacity: 0, filter: 'blur(3px)', transform: 'scale(.96)' }, {}], { duration: 220, easing: 'ease-out' })
        const gone = () => old.holder.remove()
        old.holder.animate([{}, { opacity: 0, filter: 'blur(3px)', transform: 'scale(.96)' }], { duration: 140, easing: 'ease-out', fill: 'forwards' }).finished.then(gone, gone)
      }
    }
  }
  private measure() {
    for (const part of this.parts) {
      const r = this.found.get(part.id)?.getBoundingClientRect(), zoom = part.zoom ?? 1
      if (r && (r.width || r.height)) this.inside.set(part.id, { w: (part.crop?.w ?? r.width) * zoom, h: (part.crop?.h ?? r.height) * zoom })
    }
    this.live = this.inside.get(this.manifest.root.id) ?? null
  }
  private wordsOf(part: Part) {
    const caption = this.els.caption.get(part.id)
    if (!this.words.has(part.id) && caption) this.words.set(part.id, { w: Math.max(...[...caption.children].map((c) => (c as HTMLElement).offsetWidth)) + 16, h: caption.offsetHeight })
    return this.words.get(part.id) ?? { w: 0, h: 0 }
  }
  /** How large the panel of a part wants to be. */
  private natural(part: Part): Size {
    const { w, h } = this.inside.get(part.id) ?? { w: 0, h: 0 }
    return { w: Math.max(w + 2 * ROOM, this.wordsOf(part).w, 116), h: Math.max(h + 2 * ROOM, 60) }
  }
  private card = (part: Part, panel: Size): Size => ({ w: panel.w + 2 * EDGE, h: panel.h + 2 * EDGE + this.wordsOf(part).h })
  /** The frame around the part under the pointer, on the real component. */
  private aim(page: Document) {
    const spot = this.spot
    if (!spot) return
    const part = this.parts.find((p) => p.id === this.pointed)
    const el = this.aimed?.isConnected ? this.aimed : part && part !== this.manifest.root ? this.found.get(part.id) : null
    if (el) {
      const b = el.getBoundingClientRect()
      const round = Math.min(parseFloat(page.defaultView!.getComputedStyle(el).borderTopLeftRadius) || 2, b.height / 2) + 2
      const fresh = !spot.hasAttribute('data-on')
      if (fresh) spot.style.transition = 'opacity 140ms'
      Object.assign(spot.style, { transform: `translate(${px(b.x - FRAME.w / 2 - 2)}, ${px(b.y - FRAME.h / 2 - 2)})`, width: px(b.width + 4), height: px(b.height + 4), borderRadius: px(round) })
      if (fresh) {
        void spot.offsetWidth
        spot.style.transition = ''
      }
    }
    spot.toggleAttribute('data-on', Boolean(el))
  }

  private place() {
    const root = this.manifest.root
    // read everything first, write after
    const cards: Record<string, Size> = {}
    for (const part of this.parts) {
      if (!this.inside.has(part.id)) continue
      const natural = this.natural(part)
      const p = this.panels.get(part.id) ?? { off: { w: spring(0), h: spring(0) }, shown: natural }
      // a leap that no value made, such as another option: get there from the size it had
      if (p.natural && !this.flowing && !still()) for (const k of ['w', 'h'] as const) {
        const leap = p.natural[k] - natural[k]
        if (Math.abs(leap) > 2) p.off[k].x += leap
      }
      p.natural = natural
      p.shown = { w: natural.w + p.off.w.x, h: natural.h + p.off.h.x }
      this.panels.set(part.id, p)
      cards[part.id] = this.card(part, p.shown)
    }
    const { boxes, lines, bounds } = layout(root, cards)
    this.boxes = boxes
    if (!this.flowing) {
      this.bounds = bounds
      this.goals = boxes
    }
    for (const part of this.parts) {
      const box = boxes[part.id]!, p = this.panels.get(part.id), panel = this.els.panel.get(part.id)
      this.els.place.get(part.id)?.style.setProperty('transform', `translate(${px(box.x)}, ${px(box.y)})`)
      if (panel && p) Object.assign(panel.style, { width: px(p.shown.w), height: px(p.shown.h) })
    }
    for (const l of lines) {
      const g = this.els.line.get(l.id)
      if (!g) continue
      const [path, dot, tip] = g.children as unknown as [SVGPathElement, SVGCircleElement, SVGPathElement]
      if (this.paths.get(l.id) === l.d) continue
      this.paths.set(l.id, l.d)
      path.setAttribute('d', l.d)
      dot.setAttribute('transform', `translate(${l.dot.x} ${l.dot.y})`)
      tip.setAttribute('transform', `translate(${l.tip.x} ${l.tip.y})`)
    }
    if (this.ring && this.around && this.chosen) {
      const b = this.ringBox()
      Object.assign(this.ring.style, { transform: `translate(${px(b.x)}, ${px(b.y)})`, width: px(b.w), height: px(b.h) })
    }
    if (this.marked && (!this.marks || this.marked.id !== this.chosen)) {
      this.els.marks.get(this.marked.id)?.removeAttribute('data-on') // the drawing stays while it fades
      this.marked = null
    }
    const marks = this.marks, svg = this.els.marks.get(this.chosen!)
    if (marks && svg) {
      const size = this.inside.get(this.chosen!)!
      const { w, h } = this.panels.get(this.chosen!)!.shown
      const text = `<g transform="translate(${+((w - size.w) / 2).toFixed(3)} ${+((h - size.h) / 2).toFixed(3)})">${draw(marks)}</g>`
      if (this.marked?.kind !== marks.kind) {
        svg.dataset.kind = marks.kind
        svg.setAttribute('data-on', '')
        if (this.marked && !still()) svg.animate([{ opacity: 0 }, {}], { duration: 180, easing: 'ease-out' })
        this.marked = { id: this.chosen!, kind: marks.kind }
      }
      if (this.drawn !== text) svg.innerHTML = this.drawn = text
    }
    if (!this.flowing && this.live && (this.told.w !== this.live.w || this.told.h !== this.live.h)) {
      this.told = this.live
      this.onLive()
    }
  }
  private ringBox(): Box {
    const { from, go } = this.around!
    const to = this.boxes[this.chosen!] ?? from
    const mix = (a: number, b: number) => a + (b - a) * go.x
    return { x: mix(from.x, to.x), y: mix(from.y, to.y), w: mix(from.w, to.w), h: mix(from.h, to.h), depth: 0 }
  }
}
