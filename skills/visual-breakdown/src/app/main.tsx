import { AnimatePresence, motion, MotionConfig } from 'motion/react'
import { memo, StrictMode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { classOf, flat, groupOf, pixels, type Disk, type Manifest, type Part, TABS, tabOf, type Setting, type Spot, type Tab, type Value, type Values, type Work } from '../manifest'
import { Tabs, Note, Save, Tip, type Message } from './bar'
import { Camera } from './camera'
import { Choice, Field } from './field'
import { Finder } from './finder'
import { Island, Item, Words } from './flow'
import { Icon } from './icons'
import { Composer, OWN, Pin, Thread, Threads, type Where } from './notes'
import { Picker } from './picker'
import { FLOW, still } from './spring'
import { FRAME, ROOM, Stage } from './stage'
import { thumb } from './thumb'
import { build, present } from './tree'

const { onUpdate, onWork } = window.breakdown!
const slug = new URLSearchParams(location.search).get('c') ?? ''
const NOTHING: Manifest = { root: { id: '', name: '', file: '', tag: { text: '' }, values: [] }, values: {} }
/** The same thing in the code, also when lines above it changed. */
const signature = (v: Value | undefined) => v && `${v.file} ${v.kind} ${v.utility} ${v.label}`

const fileName = (path: string) => path.split('/').pop()!
const listed = (names: string[]) => names.join(', ').replace(/, ([^,]*)$/, ' and $1')
const keep = <T extends Element>(map: Map<string, T>, id: string) => (el: T | null) => void (el ? map.set(id, el) : map.delete(id))

async function ask<T = Disk>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/__breakdown/${path}?c=${encodeURIComponent(slug)}`, body ? { method: 'POST', body: JSON.stringify(body) } : undefined)
  const answer = await response.json()
  if (!response.ok) throw new Error(answer.error)
  return answer
}

const READABLE = 0.85 // how large a card has to be shown to work on it

function App() {
  const [stage] = useState(() => new Stage())
  const [camera] = useState(() => new Camera())
  const frame = useRef<HTMLIFrameElement>(null)
  const [example, setExample] = useState<{ name: string; preview: string; file: string } | null>(null)
  const [disk, setDisk] = useState<Disk | null>(null)
  const [manifest, setManifest] = useState(NOTHING)
  const root = manifest.root
  const { parts, parentOf } = useMemo(() => {
    const parts = flat(manifest.root)
    return { parts, parentOf: new Map(parts.flatMap((p) => (p.parts ?? []).map((c) => [c.id, p] as const))) }
  }, [manifest])
  const unfolded = useRef(new Set<string>())
  const seen = useRef(false) // the component is on the canvas
  const [finding, setFinding] = useState(!slug)
  const [work, setWork] = useState<Work | null>(null)
  const [commenting, setCommenting] = useState(false) // the next click is where a comment goes
  const [draft, setDraft] = useState<{ on: string; spot: Spot | null; about?: string; where: Where } | null>(null)
  const [reading, setReading] = useState<string | null>(null) // the comment that is open
  const [listing, setListing] = useState(false)
  const [going, setGoing] = useState<number | null>(null)
  const [pictures, setPictures] = useState(0)
  const pointer = useRef<HTMLSpanElement>(null)
  const [tab, setTab] = useState<Tab>('Layout')
  const [together, setTogether] = useState(false) // the same values change along
  const [now, setNow] = useState<Values>({})
  const [ready, setReady] = useState(false)
  const [open, setOpen] = useState(false)
  const [chosen, setChosen] = useState<string | null>(null)
  const [looking, setLooking] = useState<{ id: string; field: HTMLElement } | null>(null) // the value being changed or pointed at
  const [picker, setPicker] = useState<{ id: string; field: HTMLElement; anchor: DOMRect; opening: number } | null>(null)
  const openings = useRef(0)
  const [trial, setTrial] = useState<Setting | null>(null) // the token under the pointer in the list
  const [held, setHeld] = useState(false)
  const [zoom, setZoom] = useState(3)
  const [dark, setDark] = useState(false)
  const [note, setNote] = useState<Message | null>(null)
  const [saving, setSaving] = useState(false)

  const part = parts.find((p) => p.id === chosen)
  const changed = disk ? Object.keys(now).filter((id) => id in disk.values && now[id] !== disk.values[id]) : []
  const newer = Boolean(work && work.shown !== work.kept) // what is on the canvas isn't in the code
  const fail = (error: unknown) => setNote({ text: (error as Error).message, bad: true })

  const size = (value: Value, from = now) => pixels(from[value.id], groupOf(value.kind), disk!.tokens)
  /** A size that was a token in the code stays one when another token has exactly that size. */
  const settle = (value: Value, n: number): Setting => {
    const group = groupOf(value.kind)
    if (n === size(value, disk!.values)) return disk!.values[value.id]!
    return (typeof disk!.values[value.id] === 'string' && group && disk!.tokens[group].find((t) => t.px === n)?.name) || n
  }

  /** The parts, from the page as it is now. */
  const shape = useCallback((next: Disk) => {
    const page = frame.current?.contentDocument
    const made = page && build(page, next, example?.name ?? slug, latest.current.manifest, unfolded.current)
    if (!made) return
    // everything the page has now, also what is no part
    stage.use(made, next.values, new Set([...page.querySelectorAll<HTMLElement>('[data-bd]')].map((el) => el.dataset.bd!)))
    latest.current.manifest = made
    setManifest(made)
  }, [stage, example])
  // The values in the source, now and whenever the source changes
  const latestDisk = useRef<Disk | null>(null)
  const take = useCallback((next: Disk, mine: (values: Values) => Values) => {
    const before = latestDisk.current
    latestDisk.current = next
    if (before) stage.forget(Object.keys(next.values).filter((id) => signature(before.defs[id]) !== signature(next.defs[id])), next.values)
    setDisk(next)
    setWork(next.work)
    setNow(mine)
    shape(next)
    stage.rebase(next.values)
  }, [stage, shape])
  const read = useCallback(async () => {
    const next = await ask('state')
    const before = latestDisk.current
    const kept = (id: string, mine: Values) => id in mine && mine[id] !== before?.values[id] && signature(before?.defs[id]) === signature(next.defs[id])
    take(next, (mine) => Object.fromEntries(Object.entries(next.values).map(([id, n]) => [id, kept(id, mine) ? mine[id]! : n])))
  }, [take])
  // First the example, then its page, and from what is on that page the parts
  useEffect(() => {
    if (slug) void ask('draft', { values: {} }).catch(() => {}).then(() => ask<NonNullable<typeof example>>('open')).then(setExample).catch(fail)
  }, [])
  useEffect(() => {
    if (!example) return
    document.title = `${example.name}, taken apart`
    const again = () => { if (latestDisk.current) void read().catch(fail) }
    stage.onNew = () => {
      const page = frame.current?.contentDocument, disk = latestDisk.current
      const ids = [...page?.querySelectorAll<HTMLElement>('[data-bd]') ?? []].map((el) => el.dataset.bd!)
      if (disk && ids.every((id) => disk.elements[id])) shape(disk)
      else void read().catch(fail)
    }
    stage.touch()
    const patience = setTimeout(() => {
      if (!seen.current && !frame.current?.contentWindow?.broken) setNote({ text: `${example.name} shows nothing with this example. Change it in ${example.file}`, bad: true })
    }, 6000)
    const off = onUpdate(again)
    return () => { off(); clearTimeout(patience) }
  }, [read, shape, example, stage])

  /** The values that change along, for as long as the same field is in use: on its way it may meet others. */
  const group = useRef<{ id: string; ids: string[] } | null>(null)
  const twins = (id: string, from = now) => {
    const { kind } = manifest.values[id]!
    return Object.values(manifest.values).filter((v) => v.id !== id && v.kind === kind && !v.optional && from[v.id] === from[id]).map((v) => v.id)
  }
  const alter = (from: Values, id: string, to: Setting): Values => {
    if (group.current?.id !== id) group.current = { id, ids: together ? [id, ...twins(id, from)] : [id] }
    return { ...from, ...Object.fromEntries(group.current.ids.map((i) => [i, to])) }
  }
  useEffect(() => { if (!looking && !picker) group.current = null }, [looking, picker])

  // Try the new values on the real component and on the copies
  const tried = useMemo(() => (picker && trial !== null ? alter(now, picker.id, trial) : now), [now, picker, trial])
  useLayoutEffect(() => {
    if (!disk) return
    stage.set(tried, disk.tokens)
    if (!stage.held) latest.current.refit()
  }, [stage, tried, disk])
  useLayoutEffect(() => { stage.held = held; stage.touch() }, [stage, held])
  useEffect(() => { if (!picker) latest.current.refit() }, [picker, chosen])
  useLayoutEffect(() => stage.choose(chosen), [stage, chosen])
  useLayoutEffect(() => { stage.open = open; stage.touch() }, [stage, open])
  useLayoutEffect(() => {
    const id = picker?.id ?? looking?.id
    stage.look(id ? manifest.values[id]?.kind ?? null : null)
  }, [stage, picker, looking])

  // Plain numbers can't be tried with styles: the server hands out the file with the new number in it
  const plain = Object.values(disk?.defs ?? {}).filter((v) => !v.utility).map((v) => v.id)
  const numbers = plain.map((id) => now[id]).join()
  const drafted = useRef(false)
  useEffect(() => {
    if (!disk) return
    const mine = Object.fromEntries(plain.filter((id) => now[id] !== disk.values[id]).map((id) => [id, now[id]]))
    if (!Object.keys(mine).length && !drafted.current) return
    const timer = setTimeout(() => {
      drafted.current = Object.keys(mine).length > 0
      ask('draft', { values: mine }).catch(fail)
    }, 120)
    return () => clearTimeout(timer)
  }, [numbers, disk])

  // Where the canvas goes
  const above = 32
  const below = (tabs = 40) => (matchMedia('(max-width: 1080px)').matches ? 140 : 92) + tabs // the bar has two rows then
  const side = listing ? 376 : 0 // the list on the right
  const wide = () => innerWidth - (innerWidth > 1000 ? side : 0)
  const frameOn = ({ left, right, top, bottom }: Stage['bounds'], most: number) => {
    const z = Math.min(most, (wide() - 64) / (right - left), (innerHeight - above - below()) / (bottom - top))
    return { x: (left + right) / 2 + (innerWidth - wide()) / 2 / z, y: (top + bottom) / 2 + (below() - above) / 2 / z, z }
  }
  const whole = () => frameOn(stage.bounds, 1.5)
  const close = () => {
    const { w, h } = stage.live ?? { w: 300, h: 40 }
    const z = Math.min(3, (wide() - 48) / w, (innerHeight - 2 * below(0)) / h)
    return { x: (innerWidth - wide()) / 2 / z, y: 4 + ROOM + h / 2, z }
  }
  /** A part that is too small to see the change, or out of sight, comes closer. */
  const approach = (id: string) => {
    const box = stage.goals[id]
    if (!box) return
    const { x, y, z } = camera.goal
    const left = (box.x - x) * z + innerWidth / 2, top = (box.y - y) * z + innerHeight / 2
    const seen = left > 0 && top > 0 && left + box.w * z < wide() && top + box.h * z < innerHeight - below() + 20
    const near = frameOn({ left: box.x - 24, right: box.x + box.w + 24, top: box.y - 40, bottom: box.y + box.h + 24 }, 1.25)
    if (seen && z >= Math.min(READABLE, near.z) - 0.01) return
    camera.glide(near, { pull: 11 })
    camera.fitted = 'part'
  }
  const toggle = (to = !open) => {
    setOpen(to)
    setPicker(null)
    if (!to) {
      setChosen(null)
      setLooking(null)
      stage.point(null)
    }
    if (to) fit(11)
    else camera.glide(close(), { pull: 11 })
  }
  const fit = (pull?: number) => {
    camera.glide(whole(), { pull })
    camera.fitted = 'all'
  }
  /** Cards grew behind the bar, or there is room again: show everything, unless the canvas was put somewhere by hand. */
  const refit = () => {
    if (!open || !camera.fitted || picker) return
    if (camera.fitted === 'part') return void (chosen ? approach(chosen) : fit(11))
    const to = whole(), { x, y, z } = camera.goal
    if (Math.hypot(to.x - x, to.y - y) * z > 4 || Math.abs(to.z / z - 1) > 0.01) fit()
  }

  useEffect(() => {
    if (!seen.current) return
    if (open) latest.current.refit()
    else camera.glide(close(), { pull: 11 })
  }, [listing])

  // Comments and versions
  const live = () => frame.current?.contentDocument ?? null
  /** Describes an element so that it can be found again after the code has changed. */
  const spotOf = (el: HTMLElement, x: number, y: number): Spot | null => {
    const id = el.dataset.bd!, code = disk?.elements[id]
    if (!code) return null
    const name = parts.find((p) => p.id === id)?.name ?? code.name ?? code.tag
    return { file: code.file, line: code.line, component: code.component, tag: code.tag, name, nth: [...live()!.querySelectorAll(`[data-bd="${id}"]`)].indexOf(el), x, y }
  }
  const find = (spot: Spot | null): HTMLElement | null => {
    const d = latestDisk.current
    if (!spot || !d) return stage.elementOf(manifest.root.id) ?? null
    const like = Object.values(d.elements).filter((e) => e.file === spot.file && e.component === spot.component && e.tag === spot.tag)
    like.sort((a, b) => Math.abs(a.line - spot.line) - Math.abs(b.line - spot.line))
    for (const e of like) { const all = live()?.querySelectorAll<HTMLElement>(`[data-bd="${e.id}"]`); if (all?.length) return all[spot.nth] ?? all[0]! }
    return null
  }
  /** A pin inside of it would hide it. */
  const small = (el: Element) => el.getBoundingClientRect().height * camera.view().z < 120
  /** On the real component, or on the card of a part that can't be seen there. */
  const whereOf = (spot: Spot | null): Where => () => {
    const el = find(spot)
    if (!el) return null
    const at = el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? stage.whereIs(el, small(el) ? 1 : spot?.x ?? 1, small(el) ? 0 : spot?.y ?? 0) : null
    const card = at ? undefined : stage.cardOf(el.dataset.bd!)
    return at ?? (card ? { x: card.x + card.w, y: card.y } : null)
  }
  const comment = (on = !commenting) => {
    setCommenting(on)
    setDraft(null)
    setReading(null)
    setPicker(null)
    setFinding(false)
    stage.aimAt(null)
  }
  /** What a comment would be on, at this point of the window. */
  const under = (x: number, y: number): { on: string; spot: Spot | null; el?: HTMLElement; where: Where } => {
    const page = live(), r = frame.current?.getBoundingClientRect()
    const place = document.elementsFromPoint(x, y).find((e) => e.closest('.bd-place:not([data-root])'))?.closest<HTMLElement>('.bd-place')
    const part = open ? parts.find((p) => p.id === place?.dataset.id) : undefined
    if (part) {
      const el = stage.elementOf(part.id)
      const spot = el ? spotOf(el, 0.5, 0.5) : null
      if (spot) return { on: part.name, spot, el, where: whereOf(spot) }
    }
    if (page && r) {
      const z = r.width / FRAME.w, px = (x - r.x) / z, py = (y - r.y) / z
      const el = page.elementFromPoint(px, py)?.closest<HTMLElement>('[data-bd]')
      const b = el?.getBoundingClientRect(), spot = el && b && spotOf(el, (px - b.x) / b.width, (py - b.y) / b.height)
      if (el && spot) return { on: spot.name, spot, el, where: whereOf(spot) }
    }
    const v = camera.view(), at = { x: v.x + (x - innerWidth / 2) / v.z, y: v.y + (y - innerHeight / 2) / v.z }
    return { on: 'the whole component', spot: null, where: () => at }
  }
  useEffect(() => { live()?.documentElement.classList.toggle('bd-commenting', commenting) }, [commenting])
  useEffect(() => { if (!draft) stage.aimAt(null) }, [draft, commenting])
  const send = async (body: { id?: string; text: string; spot?: Spot | null; about?: string }) => {
    if (!disk) return
    try {
      const next = await ask('note', { ...body, values: Object.fromEntries(changed.map((id) => [id, now[id]])), stamps: disk.stamps })
      drafted.current = false
      take(next, () => next.values)
      setDraft(null)
      setCommenting(false)
      if (listing) setReading(body.id ?? next.work.notes.at(-1)!.id)
      else if (body.id) setReading(null)
      if (!listing && !next.work.agent) setNote({ text: 'Kept for later. There is no agent here to work on it.' })
    } catch (error) {
      fail(error)
      throw error
    }
  }
  const show = async (n: number) => {
    if (n === work?.shown || going !== null) return
    if (changed.length) return setNote({ text: 'Save the values you changed first, or put them back', bad: true })
    setGoing(n)
    try {
      const next = await ask('show', { n })
      take(next, () => next.values)
    } catch (error) {
      fail(error)
    }
    setGoing(null)
  }
  const list = (to = !listing) => {
    setListing(to)
    if (!to) setReading(null)
    stage.aimAt(null)
  }
  // The list opens at the thread that needs an answer, or the one that is on the canvas
  useEffect(() => {
    if (!listing || !work || reading) return
    const { notes, versions, shown } = work
    setReading(notes.find((n) => n.state === 'asks')?.id ?? notes.find((n) => n.versions.includes(shown))?.id ?? (!notes.length && versions.length > 1 ? OWN : null))
  }, [listing, !work])
  const drop = async (id: string) => {
    setReading(null)
    await ask('drop', { id }).then((next) => setWork(next.work), fail)
  }
  // The agent tells what it is doing, and when there is a new version
  const news = (next: Work) => {
    const before = latest.current.work
    setWork(next)
    latest.current.work = next
    if (!before) return
    for (const n of next.notes) {
      const old = before.notes.find((o) => o.id === n.id)
      if (!old || old.state === n.state) continue
      const said = n.said.at(-1)!.text
      if (listing && (!reading || reading === n.id)) { setReading(n.id); continue } // it is told there
      if (n.state === 'done') setNote({ text: said, ...(next.shown !== before.shown ? { action: { label: 'Back', run: () => { setNote(null); void latest.current.show(before.shown) } } } : n.versions.length ? { action: { label: 'Show', run: () => { setNote(null); void latest.current.show(n.versions.at(-1)!) } } } : {}) })
      if (n.state === 'asks') setNote({ text: said, action: { label: 'Answer', run: () => { setNote(null); setReading(n.id) } } })
      if (n.state === 'stuck') setNote({ text: `The agent stopped. ${n.doing ?? ''}`, bad: true })
    }
    if (next.shown !== before.shown) void read().catch(fail)
  }
  useEffect(() => onWork(({ slug: of, work }) => { if (of === slug) latest.current.news(work) }), [])
  // A picture of every version, the first time it is on the canvas and everything has come to rest
  const pictured = useRef(new Set<string>())
  const picture = () => {
    const el = stage.elementOf(manifest.root.id), rough = changed.length > 0, key = `${work?.shown} ${dark}${rough ? ' rough' : ''}`
    if (!el || !work || going !== null || pictured.current.has(key) || (rough && pictured.current.has(`${work.shown} ${dark}`))) return
    pictured.current.add(key)
    requestIdleCallback(() => {
      const html = el.isConnected ? thumb(el) : null
      if (html) void fetch(`/__breakdown/thumb?c=${slug}`, { method: 'POST', body: JSON.stringify({ n: work.shown, text: html }) }).then(() => setPictures((n) => n + 1), () => {})
    }, { timeout: 2000 })
  }

  const save = async () => {
    if (!disk || !(changed.length || newer) || saving) return
    setSaving(true)
    setPicker(null)
    try {
      const next = await ask('save', { values: Object.fromEntries(changed.map((id) => [id, now[id]])), stamps: disk.stamps })
      drafted.current = false
      take(next, () => next.values)
      setNote({ text: `Saved in ${listed(next.files!.map(fileName))}`, action: { label: 'Undo', run: undo } })
    } catch (error) {
      setNote({ text: `Not saved. ${(error as Error).message}`, bad: true })
    }
    setSaving(false)
  }
  const undo = async () => {
    try {
      const next = await ask('undo', { values: {} })
      take(next, () => next.values)
      setNote({ text: `Put back in ${listed(next.files!.map(fileName))}` })
    } catch (error) {
      fail(error)
    }
  }
  useEffect(() => {
    if (!note || note.bad) return
    const timer = setTimeout(() => setNote(null), 8000)
    return () => clearTimeout(timer)
  }, [note])

  const theme = () => {
    const pages = [document.documentElement, frame.current?.contentDocument?.documentElement].filter((el) => el != null)
    const turn = () => {
      flushSync(() => setDark(!dark))
      for (const el of pages) {
        el.classList.add('bd-turning') // the whole picture melts already
        el.setAttribute('data-theme', dark ? 'light' : 'dark')
      }
      stage.color(100)
    }
    const done = () => pages.forEach((el) => el.classList.remove('bd-turning'))
    if (still() || !document.startViewTransition) {
      turn()
      setTimeout(done, 100)
    } else document.startViewTransition(turn).finished.finally(done)
  }

  const [more] = useState(() => (p: Part) => {
    unfolded.current.add(p.id)
    latest.current.unfold()
  })
  const [pick] = useState(() => (p: Part) => { if (!latest.current.dragged() && !latest.current.commenting) latest.current.choose(p) })
  const choose = (p: Part) => {
    setPicker(null)
    setChosen(p.id)
    setLooking(null)
    approach(p.id)
  }
  const keys = (e: KeyboardEvent) => {
    if (((e.metaKey || e.ctrlKey) && e.key === 'k') || (e.key === '/' && !(e.target as Element).closest?.('input, textarea, [contenteditable]'))) {
      e.preventDefault()
      setPicker(null)
      setFinding(true)
    } else if ((e.metaKey || e.ctrlKey) && e.key === 's') {
      e.preventDefault()
      void save()
    } else if (e.key === 'Escape') {
      if (draft) setDraft(null)
      else if (commenting) comment(false)
      else if (reading) setReading(null)
      else if (finding && slug) setFinding(false)
      else if (picker) setPicker(null)
      else if (chosen) {
        setChosen(null)
        setLooking(null)
      } else if (open) toggle(false)
      else if (listing) setListing(false)
    } else if (/^[ch]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && slug && !(e.target as Element).closest?.('input, textarea, [contenteditable]')) {
      e.preventDefault()
      if (e.key === 'c') comment()
      else list()
    } else if (e.key.startsWith('Arrow') && open && document.activeElement?.matches('.bd-pick, body')) {
      const current = part ?? root
      const up = parentOf.get(current.id)
      const row = up?.parts ?? [current]
      const at = row.findIndex((p) => p.id === current.id)
      const next = !chosen ? root : { ArrowUp: up, ArrowDown: current.parts?.[0], ArrowLeft: row[at - 1], ArrowRight: row[at + 1] }[e.key]
      if (!next) return
      e.preventDefault()
      choose(next)
      stage.els.caption.get(next.id)?.focus({ preventScroll: true })
    }
  }
  const wheel = (e: WheelEvent, inside = false) => {
    if (!inside && (e.target as Element).closest?.('.bd-picker')) return
    e.preventDefault()
    let { clientX: x, clientY: y } = e
    if (inside) {
      const r = frame.current!.getBoundingClientRect()
      const z = r.width / FRAME.w
      x = r.x + x * z
      y = r.y + y * z
    }
    // a mouse wheel goes in big steps: smooth those out. A trackpad is smooth by itself.
    const notch = e.deltaMode !== 0 || Math.max(Math.abs(e.deltaX), Math.abs(e.deltaY)) >= 40
    const unit = e.deltaMode === 1 ? 30 : 1
    if (e.ctrlKey || e.metaKey) camera.zoomAt((notch ? camera.goal : camera.view()).z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY * unit)) * 0.006), x, y, notch)
    else camera.pan(-e.deltaX * unit, -e.deltaY * unit, notch)
  }
  const latest = useRef({ keys, wheel, close, whole, refit, open, choose, look: () => {}, unfold: () => {}, news: (_: Work) => {}, show: async (_: number) => {}, picture: () => {}, comment: () => {}, list: () => {}, work: null as Work | null, manifest: null as Manifest | null, commenting: false, dragged: () => dragged.current })
  Object.assign(latest.current, { news, show, picture, work, commenting: commenting || draft !== null, unfold: () => { if (disk) shape(disk); camera.fitted = 'all' }, keys, wheel, close, whole, refit, open, choose })
  const [{ onKey, onWheel, onWheelInside }] = useState(() => ({
    onKey: (e: KeyboardEvent) => latest.current.keys(e),
    onWheel: (e: WheelEvent) => latest.current.wheel(e),
    onWheelInside: (e: WheelEvent) => latest.current.wheel(e, true),
  }))

  const connect = useCallback(() => {
    const page = frame.current?.contentDocument
    if (!page?.body || !page.getElementById('live') || page.readyState !== 'complete' || page.body.dataset.connected !== undefined) return
    page.body.dataset.connected = ''
    page.documentElement.dataset.theme = document.documentElement.dataset.theme
    page.addEventListener('keydown', onKey)
    page.addEventListener('pointerdown', () => { setPicker(null); setFinding(false) })
    const said = () => setNote({ text: `${example?.name ?? 'This component'} can’t be shown: ${page.defaultView!.broken} If it needs something around it, add that in ${example?.file ?? 'its example'}`, bad: true })
    page.defaultView!.onBroken = said
    const plain = () => setNote({ text: `Shown without the styles of the repo: ${page.defaultView!.unstyled}`, bad: true })
    page.defaultView!.onUnstyled = plain
    if (page.defaultView!.unstyled) plain()
    if (page.defaultView!.broken) said()
    page.defaultView!.addEventListener('wheel', onWheelInside, { passive: false })
    stage.connect(frame.current!)
  }, [stage, onKey, onWheelInside, example])
  useLayoutEffect(() => {
    camera.onZoom = setZoom
    // First sight: right in the middle, without a move
    stage.onLive = () => {
      if (seen.current && latest.current.open) return
      if (seen.current) camera.glide(latest.current.close())
      else camera.jump(latest.current.open ? latest.current.whole() : latest.current.close())
      if (latest.current.open) camera.fitted = 'all'
      seen.current = true
      setReady(true)
    }
    stage.onRest = () => { latest.current.refit(); latest.current.look(); latest.current.picture() }
    addEventListener('keydown', onKey)
    addEventListener('wheel', onWheel, { passive: false })
    addEventListener('resize', camera.draw)
    connect()
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('wheel', onWheel)
      removeEventListener('resize', camera.draw)
    }
  }, [connect, camera, stage, onKey, onWheel])

  // Drag the canvas. A drag that starts on a card moves the canvas too, and doesn't choose the card.
  const hold = useRef<{ x: number; y: number; moved: boolean; keep: boolean; trail: [time: number, x: number, y: number][] } | null>(null)
  const dragged = useRef(false)

  const look = (id: string, field: HTMLElement | null) => setLooking((was) => (field ? { id, field } : was?.id === id ? null : was))
  // A class that only counts in another state isn't on the part now
  const page = frame.current?.contentDocument
  const seenOn = (p: Part) => present(p, manifest, page, (v) => [disk?.values[v.id], now[v.id]].map((s) => classOf(v, s ?? '')))
  const [, setSeen] = useState('')
  latest.current.look = () => setSeen(part ? seenOn(part).map((v) => v.id).join() : '')
  const shown = part && disk ? seenOn(part) : []
  const picked = picker && manifest.values[picker.id]
  const lit = looking && !picker ? manifest.values[looking.id] : null
  const alike = lit && !lit.optional && disk ? twins(lit.id).length : 0
  // More than fits in one look comes in groups
  const kinds = TABS.filter((t) => shown.some((v) => tabOf(v.kind) === t))
  const tabs = shown.length > 5 && kinds.length > 1 ? kinds : []
  const active = tabs.includes(tab) ? tab : tabs[0]
  const cell = (value: Value, i: number) => {
    const setting = now[value.id]
    const group = groupOf(value.kind)
    const common = {
      value, off: setting === undefined, changed: setting !== disk!.values[value.id], picking: picker?.id === value.id,
      onLook: (field: HTMLElement | null) => look(value.id, field),
      onPicker: (field: HTMLElement) => {
        setTrial(null)
        setPicker(picker?.id === value.id ? null : { id: value.id, field, anchor: field.getBoundingClientRect(), opening: openings.current++ })
      },
    }
    if (group === 'color' || group === 'shadow') {
      const token = disk!.tokens[group].find((t) => t.name === setting)
      const style = token?.value ?? (setting ? String(setting) : undefined)
      const name = setting ? String(setting) : 'None'
      return <Item key={value.id} watch={row} after={i * 0.018}><Choice {...common} name={name} look={group === 'color' ? { background: style } : { boxShadow: style }}><Words>{name}</Words></Choice></Item>
    }
    return (
      <Item key={value.id} watch={row} after={i * 0.018}>
        <Field
          {...common} now={size(value)} token={group ? (typeof setting === 'string' ? setting : undefined) : null} onHold={setHeld}
          onChange={(n) => { setPicker(null); setNow((v) => alter(v, value.id, settle(value, n))) }}
        />
      </Item>
    )
  }
  const busy = work?.notes.filter((n) => n.state !== 'done').length ?? 0
  const row = `${chosen} ${changed.length > 0} ${newer}`

  return (
    <main
      className="bd-app" data-open={open || undefined} data-ready={ready || undefined} data-near={zoom >= 1.8 || undefined}
      data-commenting={commenting || undefined}
      onPointerDown={(e) => {
        dragged.current = false
        const target = e.target as Element
        if (target.closest('.bd-pinned, .bd-versions')) return
        if (!listing) setReading(null)
        if (draft) { setDraft(null); return }
        if (!target.closest('.bd-picker') && !picker?.field.contains(target)) setPicker(null)
        if (slug && !target.closest('.bd-picker, .bd-title')) setFinding(false)
        if (e.button > 1 || target.closest('.bd-bar > *, .bd-note, .bd-picker')) return
        hold.current = { x: e.clientX, y: e.clientY, moved: false, keep: picker !== null, trail: [] } // a click beside the list only closes the list
      }}
      onPointerMove={(e) => {
        const h = hold.current
        if (commenting && !draft && !h?.moved) {
          const over = (e.target as Element).closest('.bd-bar > *, .bd-versions, .bd-pinned') ? null : under(e.clientX, e.clientY)
          stage.aimAt(over?.el ?? null)
          if (pointer.current) {
            pointer.current.textContent = over ? over.on : ''
            pointer.current.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`
          }
        }
        if (!h) return
        if (!h.moved && Math.hypot(e.clientX - h.x, e.clientY - h.y) < 4) return
        if (!h.moved) {
          h.moved = dragged.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
          e.currentTarget.dataset.dragging = ''
        } else camera.pan(e.clientX - h.x, e.clientY - h.y)
        h.x = e.clientX
        h.y = e.clientY
        h.trail = [...h.trail.filter(([t]) => e.timeStamp - t < 80), [e.timeStamp, h.x, h.y]]
      }}
      onPointerUp={(e) => {
        const h = hold.current
        if (commenting && !draft && h && !h.moved) {
          const { on, spot, el, where } = under(e.clientX, e.clientY)
          setDraft({ on, spot, where, about: el?.outerHTML.replace(/ data-bd="[^"]*"/g, '').slice(0, 1500) })
          hold.current = null
          return
        }
        if (h && !h.moved && !h.keep && !(e.target as Element).closest('.bd-card')) setChosen(null)
        const first = h?.trail.find(([t]) => e.timeStamp - t < 80)
        if (h?.moved && first && e.timeStamp - h.trail.at(-1)![0] < 40) {
          const seconds = Math.max(0.016, (e.timeStamp - first[0]) / 1000)
          const vx = (e.clientX - first[1]) / seconds, vy = (e.clientY - first[2]) / seconds
          if (Math.hypot(vx, vy) > 80) camera.fling(vx, vy)
        }
        hold.current = null
        delete e.currentTarget.dataset.dragging
      }}
      onPointerCancel={(e) => { hold.current = null; delete e.currentTarget.dataset.dragging }}
    >
      <Canvas manifest={manifest} source={example ? `/live.html?p=${encodeURIComponent(example.preview)}` : undefined} onMore={more} stage={stage} camera={camera} frame={frame} connect={connect} open={open} chosen={chosen} onPick={pick} />

      <Note note={note} onClose={() => setNote(null)} />
      <div className="bd-pins">
        <AnimatePresence>
          {work?.notes.filter((n) => n.state !== 'done' || n.id === reading || listing).map((n) => (
            <Pin key={n.id} camera={camera} where={whereOf(n.spot)} state={n.state} open={n.id === reading} label={`Comment: ${n.said[0]!.text}`} onClick={() => { setDraft(null); setCommenting(false); setReading(n.id === reading ? null : n.id) }} />
          ))}
          {draft && <Pin key="new" camera={camera} where={draft.where} state="new" open label="New comment" />}
        </AnimatePresence>
        <AnimatePresence>
          {draft && <Composer key="write" camera={camera} where={draft.where} side={side} on={draft.on} onSend={(text) => send({ text, spot: draft.spot, about: draft.about })} />}
          {!draft && !listing && work?.notes.filter((n) => n.id === reading).map((n) => (
            <Thread
              key={n.id} camera={camera} where={whereOf(n.spot)} side={side} note={n} agent={work.agent} onReply={(text) => send({ id: n.id, text })} onDrop={() => void drop(n.id)}
              onShow={n.versions.length && n.versions.at(-1) !== work.shown ? () => void show(n.versions.at(-1)!) : undefined}
            />
          ))}
        </AnimatePresence>
        {commenting && !draft && <span ref={pointer} className="bd-pointer" />}
      </div>
      <AnimatePresence>{listing && work && (
        <Threads
          key="threads" work={work} slug={slug} pictures={pictures} going={going} open={reading} onOpen={(id) => { setDraft(null); setReading(id) }} onShow={(n) => void show(n)}
          onReply={(id, text) => send({ id, text })} onDrop={(id) => void drop(id)} onAim={(n) => { if (!commenting) stage.aimAt(n && find(n.spot)) }} onClose={() => list(false)}
        />
      )}</AnimatePresence>
      <Tip
        field={lit ? looking!.field : null} held={held} title={lit?.label ?? ''}
        note={lit ? `${fileName(lit.file)}:${lit.line}${lit.on.length > 1 ? `, in ${lit.on.length} places` : ''}${alike ? `, ${together ? 'with ' : ''}${alike} other${alike > 1 ? 's' : ''}${together ? '' : alike > 1 ? ' are the same' : ' is the same'}` : ''}` : ''}
      />
      <AnimatePresence>
        {picker && picked && disk && (() => {
          const group = groupOf(picked.kind)!
          const done = () => {
            setPicker(null)
            setTrial(null)
            const back = picker.field.querySelector<HTMLElement>('.bd-token') ?? picker.field
            back.focus()
          }
          return (
            <Picker
              key="picker" value={picked} group={group} setting={now[picked.id]!} size={size(picked)} tokens={disk.tokens[group]} anchor={picker.anchor} opening={picker.opening}
              optional={Boolean(picked.optional)}
              onTry={setTrial} onClose={done} onPick={(to) => { setNow((v) => alter(v, picked.id, to)); done() }}
            />
          )
        })()}
      </AnimatePresence>
      <AnimatePresence>{finding && <Finder key="finder" slug={slug} alone={!slug} onClose={() => slug && setFinding(false)} />}</AnimatePresence>
      <div className="bd-bar" role="toolbar" aria-label="Breakdown">
        <div className="bd-left">
          <button type="button" className="bd-title" aria-haspopup="dialog" aria-expanded={finding} onClick={() => { setPicker(null); setFinding(!finding) }}><Icon name="search" /><Words>{example?.name ?? 'Components'}</Words></button>
          <div className="bd-group">
          <button type="button" aria-label="Zoom out" onClick={() => camera.zoomAt(camera.goal.z / 1.25)}><Icon name="out" /></button>
          <button type="button" className="bd-zoom" aria-label="Fit in the window" onClick={() => (open ? fit() : camera.glide(close()))}><Words>{`${Math.round(zoom * 100)}%`}</Words></button>
          <button type="button" aria-label="Zoom in" onClick={() => camera.zoomAt(camera.goal.z * 1.25)}><Icon name="in" /></button>
          </div>
        </div>
        <AnimatePresence initial={false}>
          {disk && (part || changed.length > 0 || newer) && (
            <Island
              key="values" className="bd-group bd-values"
              above={tabs.length > 0 && <Tabs key="tabs" tabs={tabs} active={active!} changed={new Set(shown.filter((v) => now[v.id] !== disk.values[v.id]).map((v) => tabOf(v.kind)))} onPick={(to) => { setPicker(null); setTab(to) }} />}
            >
              <AnimatePresence initial={false} mode="popLayout">
                {part && <Item key="name" watch={row}><strong><Words>{part.name}</Words></strong></Item>}
                {tabs.length ? (
                  <Item key="panes" watch={row}>
                    <div className="bd-panes">
                      {tabs.map((t) => (
                        <motion.div
                          key={t} className="bd-pane" inert={t !== active} initial={false} transition={{ ...FLOW, visualDuration: 0.2 }}
                          animate={t === active ? { opacity: 1, x: 0, filter: 'blur(0px)' } : { opacity: 0, x: tabs.indexOf(t) < tabs.indexOf(active!) ? -10 : 10, filter: 'blur(3px)' }}
                        ><AnimatePresence initial={false} mode="popLayout">{shown.filter((v) => tabOf(v.kind) === t).map(cell)}</AnimatePresence></motion.div>
                      ))}
                    </div>
                  </Item>
                ) : shown.map(cell)}
                {!part && !changed.length && newer && <Item key="newer" watch={row}><span className="bd-none">Not in the code yet</span></Item>}
                {part && !shown.length && <Item key="none" watch={row}><span className="bd-none">Nothing to change here</span></Item>}
                {(shown.length > 0 || changed.length > 0 || newer) && (
                  <Item key="actions" watch={row}>
                    {shown.length > 0 && <button type="button" className="bd-back bd-link" aria-label="Change the same values together" title="Change the same values together" aria-pressed={together} onClick={() => { group.current = null; setTogether(!together) }}><Icon name="link" /></button>}
                    <button type="button" className="bd-back" aria-label="Back to what is saved" disabled={going !== null || !(changed.length || newer)} onClick={() => { setPicker(null); if (changed.length) setNow(disk.values); else void show(work!.kept) }}><Icon name="reset" /></button>
                    <Save count={changed.length + (newer ? 1 : 0)} saving={saving} onSave={save} />
                  </Item>
                )}
              </AnimatePresence>
            </Island>
          )}
        </AnimatePresence>
        <div className="bd-right">
          {slug && <button type="button" className="bd-single" aria-label="Comment" title="Comment (C)" aria-pressed={commenting} onClick={() => comment()}><Icon name="comment" /></button>}
          {slug && <button type="button" className="bd-single" aria-label="Threads" title="Threads (H)" aria-pressed={listing} onClick={() => list()}><Icon name="history" />
            <AnimatePresence>{busy > 0 && <motion.span className="bd-busy" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} data-asks={work!.notes.some((n) => n.state === 'asks') || undefined}>{busy}</motion.span>}</AnimatePresence>
          </button>}
          <button type="button" className="bd-single" aria-label={dark ? 'Light' : 'Dark'} onClick={theme}><span className="bd-turn" key={String(dark)}><Icon name={dark ? 'sun' : 'moon'} /></span></button>
          <button type="button" className="bd-single" aria-label="Show the parts" aria-pressed={open} onClick={() => toggle()}><Icon name="tree" /></button>
        </div>
      </div>
    </main>
  )
}

/** The cards. They only change when one is chosen or the parts are shown: all movement in them is done by the stage. */
const Canvas = memo(function Canvas({ manifest, source, onMore, stage, camera, frame, connect, open, chosen, onPick }: {
  manifest: Manifest; source: string | undefined; onMore: (p: Part) => void; stage: Stage; camera: Camera; frame: React.RefObject<HTMLIFrameElement | null>; connect: () => void; open: boolean; chosen: string | null; onPick: (p: Part) => void
}) {
  const world = useRef<HTMLDivElement>(null), ground = useRef<HTMLDivElement>(null)
  const root = manifest.root
  const { parts, depths } = useMemo(() => {
    const depths = new Map<string, number>()
    const go = (p: Part, depth: number) => { depths.set(p.id, depth); p.parts?.forEach((c) => go(c, depth + 1)) }
    go(root, 0)
    return { parts: flat(root), depths }
  }, [root])
  const depthOf = (p: Part) => depths.get(p.id)!
  useLayoutEffect(() => { stage.touch() }, [stage, root])
  useLayoutEffect(() => camera.attach(world.current, ground.current), [camera])
  return (
    <>
    <div className="bd-ground" ref={ground}><div className="bd-floor" /><div className="bd-floor bd-fine" /></div>
    <div className="bd-world" ref={world}>
      <svg className="bd-lines" aria-hidden>
        {parts.filter((p) => p !== root).map((p) => (
          <g key={p.id} ref={keep(stage.els.line, p.id)} style={{ '--bd-depth': depthOf(p) } as React.CSSProperties}>
            <path className="bd-line" pathLength="1" /><circle r="3" /><path className="bd-tipoff" d="M-4 -6h8L0 0Z" />
          </g>
        ))}
      </svg>
      {parts.map((p) => (
        <div key={p === root ? 'root' : p.id} className="bd-place" data-id={p.id} data-root={p === root || undefined} inert={!open && p !== root} ref={keep(stage.els.place, p.id)} style={{ '--bd-depth': depthOf(p) } as React.CSSProperties}>
          {p !== root && <span className="bd-tag" data-tone={p.tag.tone}>{p.tag.text}</span>}
          <div className="bd-card" data-chosen={chosen === p.id || undefined} onPointerEnter={() => open && stage.point(p.id)} onPointerLeave={() => stage.point(null)}>
            <div className="bd-panel" ref={keep(stage.els.panel, p.id)}>
              {p === root && <><iframe ref={frame} src={source} title="The component" width={FRAME.w} height={FRAME.h} onLoad={connect} /><div className="bd-spot" ref={(el) => void (stage.spot = el)} /></>}
              {<svg className="bd-marks" ref={keep(stage.els.marks, p.id) as React.Ref<SVGSVGElement>} aria-hidden />}
            </div>
            <button type="button" className="bd-pick" ref={keep(stage.els.caption, p.id) as React.Ref<HTMLButtonElement>} aria-pressed={chosen === p.id} inert={!open} onClick={() => onPick(p)}>
              <strong>{p.name}</strong>
              <small>{fileName(p.file)}</small>
            </button>
            {p.more && <button type="button" className="bd-more" inert={!open} onClick={() => onMore(p)}>{p.more} more</button>}
          </div>
        </div>
      ))}
      <div className="bd-ring" ref={(el) => void (stage.ring = el)} />
    </div>
    </>
  )
})

document.title = 'Breakdown'
createRoot(document.getElementById('app')!).render(<StrictMode><MotionConfig reducedMotion="user"><App /></MotionConfig></StrictMode>)
