/** Works out the parts of a component from what is on its page and what its code says about that. */
import { flat, type Disk, type Element as El, type Manifest, type Part, type Value } from '../manifest'

const MANY = 14 // more parts than this at once is too much to look at
const WIDE = 420, TALL = 300 // larger than this is shown smaller
const TINY = 26

const NAMES: Record<string, string> = {
  img: 'Image', Image: 'Image', video: 'Video', audio: 'Audio', canvas: 'Drawing', svg: 'Icon', input: 'Input', textarea: 'Input', select: 'Select', ul: 'List', ol: 'List', li: 'Item', p: 'Paragraph', nav: 'Navigation', header: 'Header', footer: 'Footer',
  section: 'Section', article: 'Article', aside: 'Aside', main: 'Main', form: 'Form', label: 'Label', a: 'Link', Link: 'Link', button: 'Button', table: 'Table', figure: 'Figure', figcaption: 'Caption', time: 'Time', kbd: 'Key', h1: 'Heading', h2: 'Heading', h3: 'Heading', h4: 'Heading',
}
const ROLES: Record<string, string> = { listbox: 'List', menu: 'Menu', dialog: 'Dialog', option: 'Option', menuitem: 'Item', slider: 'Slider', tab: 'Tab', tablist: 'Tabs', switch: 'Switch', tooltip: 'Tooltip', progressbar: 'Progress' }
/** Large screens win, and the page is 1280 wide. */
const SCREENS = ['', 'sm:', 'md:', 'lg:', 'xl:']

type Spot = { id: string; els: HTMLElement[]; under: Spot[] }

export function build(page: Document, disk: Disk, name: string, before: Manifest | null, unfolded: Set<string>): Manifest | null {
  const view = page.defaultView!
  const mine = (el: Element) => disk.elements[(el as HTMLElement).dataset.bd ?? '']
  const live = page.getElementById('live')!

  // Every element of the code once, under the first one that it is in
  const spots = new Map<string, Spot>()
  const all = [...page.querySelectorAll<HTMLElement>('[data-bd]')].filter((el) => mine(el))
  if (!all.length) return null
  const up = (el: Element) => { let at = el.parentElement; while (at && !(at.dataset.bd && mine(at))) at = at.parentElement; return at }
  const tops = all.filter((el) => !up(el))
  const sized = (el: Element) => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0 }
  const first = tops.find((el) => live.contains(el) && sized(el)) ?? tops.find(sized) ?? tops[0]!
  const root: Spot = { id: first.dataset.bd!, els: [], under: [] }
  spots.set(root.id, root)
  for (const el of all) {
    const id = el.dataset.bd!
    const known = spots.get(id)
    if (known) { known.els.push(el); continue }
    const above = up(el)
    const spot: Spot = { id, els: [el], under: [] }
    spots.set(id, spot)
    ;(above ? spots.get(above.dataset.bd!)! : root).under.push(spot)
  }

  const shows = (value: Value) => value.on.some((id) => spots.has(id))
  const values = Object.fromEntries(Object.entries(disk.defs).filter(([, v]) => shows(v)))
  /** Starts a component inside another one. */
  const starts = (spot: Spot, above: Spot | null) => { const el = disk.elements[spot.id]!; return el.top && el.component !== '' && (!above || disk.elements[above.id]!.component !== el.component) }
  const real = (id: string) => !disk.defs[id]!.optional
  const isCard = (spot: Spot, above: Spot | null) => spot === root || disk.elements[spot.id]!.values.some(real) || starts(spot, above)

  const draft = (spot: Spot, above: Spot | null): Part[] => {
    let under = spot.under.flatMap((s) => draft(s, spot))
    // only an icon in it, with nothing to change: that needs no card of its own
    const icon = under.length === 1 && under[0]!.tag.text === 'Icon' && !under[0]!.values.length ? under[0]! : null
    if (icon && isCard(spot, above)) under = []
    const boxes = spot.els.map((el) => el.getBoundingClientRect())
    if (!isCard(spot, above) || !boxes.some((b) => b.width && b.height)) return under
    const part = describe(spot, above, under)
    if (icon && !spot.els[0]!.textContent!.trim() && !/^(button|a)$/i.test(spot.els[0]!.tagName)) Object.assign(part, { name: icon.name, tag: icon.tag })
    return [part]
  }
  const describe = (spot: Spot, above: Spot | null, under: Part[]): Part => {
    const code = disk.elements[spot.id]!
    const el = spot.els.find((e) => e.getBoundingClientRect().width) ?? spot.els[0]!
    const style = view.getComputedStyle(el), box = el.getBoundingClientRect()
    const component = starts(spot, above)
    const text = !el.children.length && Boolean(el.textContent!.trim())
    const picture = /^(svg|canvas|img|video)$/i.test(el.tagName)
    const clear = /^(rgba\(.*, 0\)|transparent)$/.test(style.backgroundColor) && style.backgroundImage === 'none' && style.boxShadow === 'none' && style.borderTopWidth === '0px'
    const hidden = Number(style.opacity) < 0.05 || (style.visibility === 'hidden' && view.getComputedStyle(el.parentElement!).visibility !== 'hidden')
    const moves = code.values.some((id) => ['stiffness', 'damping', 'time'].includes(disk.defs[id]!.kind))
    const inside = under.reduce((n, p) => n + Math.max(1, el.querySelectorAll(`[data-bd="${p.id}"]`).length), 0)
    const each = spot.els.length > 1 && above ? Math.max(...above.els.map((a) => spot.els.filter((e) => a.contains(e)).length)) : 1
    const zoom = picture && el.tagName !== 'CANVAS' && Math.max(box.width, box.height) < TINY ? 2 : Math.max(box.width, box.height) < 16 && !text ? 2 : text && box.height < 18 ? 1.5 : Math.min(1, Math.floor(Math.min(WIDE / box.width, TALL / box.height) * 20) / 20)
    const crop = el.tagName === 'CANVAS' && box.width > 200 && box.height > 120
    return {
      id: spot.id, file: code.file, values: code.values, parts: under,
      name: component ? code.component : naming(code, el, style, text),
      tag: spot === root || (component && under.length) ? { text: 'Component' } : component && el.tagName.toLowerCase() === 'svg' ? { text: 'Icon', tone: 'orange' } : component ? { text: 'Component' } : moves ? { text: 'Moves', tone: 'blue' } : each > 1 ? { text: `${each} of these` } : { text: text ? 'Text' : 'Element' },
      ...(spot === root ? {} : crop ? { crop: { w: 66, h: 52 }, zoom: 3 } : zoom !== 1 ? { zoom: Math.max(0.1, zoom) } : {}),
      ...(!component && spot !== root && !picture && inside >= 3 && { outlines: true }),
      ...(style.position === 'absolute' && { hideAbove: true }),
      ...(clear && !text && !picture && spot !== root && { edge: true }),
      ...(hidden && { open: true }),
    }
  }
  const naming = (code: El, el: HTMLElement, style: CSSStyleDeclaration, text: boolean) => {
    const role = el.getAttribute('role') ?? ''
    if (/^(option|menuitem|tab)$/.test(role)) return ROLES[role]!
    if (code.name) return code.name
    if (ROLES[role]) return ROLES[role]!
    if (/^(button|a|label|h\d)$/i.test(el.tagName)) {
      // the first words in it: a button that changes its text often has both on top of each other
      const words = page.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let shown = ''
      while (!/\p{L}/u.test(shown) && words.nextNode()) shown = words.currentNode.nodeValue!.trim()
      const said = [shown, el.getAttribute('aria-label') ?? ''].find((t) => /\p{L}/u.test(t) && t.length <= 18)
      if (said) return said
    }
    const known = NAMES[code.tag] ?? NAMES[el.tagName.toLowerCase()]
    if (known) return known
    if (text) return 'Text'
    if (/flex/.test(style.display) && el.children.length > 1) return style.flexDirection.startsWith('column') ? 'Column' : 'Row'
    return /grid/.test(style.display) && el.children.length > 1 ? 'Grid' : 'Box'
  }

  const part = describe(root, null, root.under.flatMap((s) => draft(s, root)))
  part.name = disk.elements[root.id]!.component || name
  // What was on the page before stays: a list that is closed again, or a button that says something else now
  if (before?.root.id === part.id) {
    const now = new Set(flat(part).map((p) => p.id)), known = flat(part)
    for (const old of flat(before.root)) for (const child of old.parts ?? [])
      if (!now.has(child.id) && !spots.has(child.id) && disk.elements[child.id]) {
        const host = known.find((p) => p.id === old.id)
        if (!host) continue
        host.parts!.push({ ...child, parts: [] })
        for (const id of child.values) if (disk.defs[id]) values[id] = disk.defs[id]
        now.add(child.id)
      }
  }
  // two with the same name can't be told apart
  const names = new Map<string, number>()
  for (const p of flat(part)) { const n = (names.get(p.name) ?? 0) + 1; names.set(p.name, n); if (n > 1) p.name += ` ${n}` }
  fold(part, unfolded)
  return { root: part, values }
}

/** Large components start with their first levels. The rest comes when it is asked for. */
function fold(root: Part, unfolded: Set<string>) {
  let room = MANY
  let level = [root]
  while (level.length) {
    const next: Part[] = []
    for (const p of level) {
      const kids = p.parts ?? []
      if (!kids.length) continue
      if (kids.length <= room || unfolded.has(p.id) || p === root) {
        room -= kids.length
        next.push(...kids)
      } else {
        p.more = flat(p).length - 1
        p.parts = []
      }
    }
    level = next
  }
}

/** The values of a part that are on it at this moment: a class that is only there in another state isn't. */
export function present(part: Part, manifest: Manifest, page: Document | null | undefined, classed: (value: Value) => string[]) {
  const all = part.values.flatMap((id) => (manifest.values[id] ? [manifest.values[id]!] : []))
  if (!page) return all
  const els = [...page.querySelectorAll(`[data-bd="${part.id}"]`)]
  const has = (v: Value) => els.some((el) => classed(v).some((c) => el.classList.contains(c)))
  // right after a change the page can still have the class from before it
  const late = (v: Value) => !all.some((o) => o.utility === v.utility && o.variant === v.variant && has(o)) && els.some((el) => [...el.classList].some((c) => c.startsWith(`${v.variant ?? ''}${v.utility}-`)))
  const here = all.filter((v) => !v.utility || v.optional || !els.length || has(v) || late(v))
  // of the same class for several screens only the largest counts
  return here.filter((v) => !v.utility || !here.some((o) => o.utility === v.utility && SCREENS.indexOf(o.variant ?? '') > SCREENS.indexOf(v.variant ?? '')))
}
