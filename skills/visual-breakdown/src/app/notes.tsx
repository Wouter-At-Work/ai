import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import type { Note, Version, Work } from '../manifest'
import type { Camera } from './camera'
import { useSize, Words } from './flow'
import { Icon } from './icons'
import { FLOW, POP } from './spring'

type Point = { x: number; y: number }
/** A place on the canvas. Null while there is nothing there to point at. */
export type Where = () => Point | null

/** Keeps things on the same place of the canvas, without them growing along with it. */
function useFollow(camera: Camera, where: Where, put: (at: Point | null) => void) {
  const latest = useRef({ where, put })
  latest.current = { where, put }
  useLayoutEffect(() => {
    let frame = 0
    const go = () => {
      const at = latest.current.where(), { x, y, z } = camera.view()
      latest.current.put(at && { x: (at.x - x) * z + innerWidth / 2, y: (at.y - y) * z + innerHeight / 2 })
      frame = requestAnimationFrame(go)
    }
    go()
    return () => cancelAnimationFrame(frame)
  }, [camera])
}

export function Pin({ camera, where, state, open, label, onClick }: { camera: Camera; where: Where; state: Note['state'] | 'new'; open: boolean; label: string; onClick?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useFollow(camera, where, (at) => {
    const el = ref.current
    if (!el) return
    el.style.visibility = at ? '' : 'hidden'
    if (at) el.style.transform = `translate(${at.x}px, ${at.y}px)`
  })
  return (
    <div ref={ref} className="bd-pinned">
      <motion.button
        type="button" className="bd-pin" data-state={state} data-open={open || undefined} aria-label={label} onClick={onClick}
        initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0, transition: { duration: 0.14 } }} transition={POP}
      ><State state={state} /></motion.button>
    </div>
  )
}
/** One small sign for how far a comment is. */
export function State({ state }: { state: Note['state'] | 'new' }) {
  return (
    <span className="bd-state" data-state={state}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.i key={state} initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4 }} transition={{ ...POP, visualDuration: 0.2 }}>
          {state === 'working' ? <svg viewBox="0 0 16 16" className="bd-spin"><circle cx="8" cy="8" r="5.500" /></svg> : state === 'waiting' ? <b /> : <Icon name={state === 'done' ? 'check' : state === 'new' ? 'comment' : state === 'asks' ? 'question' : 'stuck'} />}
        </motion.i>
      </AnimatePresence>
    </span>
  )
}

const WIDTH = 288
/** A box beside a pin, on the side where there is room. */
function Bubble({ camera, where, side, label, children }: { camera: Camera; where: Where; /** Taken by the list on the right. */ side: number; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [inside, size] = useSize()
  const last = useRef<Point>({ x: innerWidth / 2 - WIDTH / 2, y: innerHeight / 3 })
  useFollow(camera, where, (at) => {
    const el = ref.current
    if (!el) return
    const p = at ?? last.current, h = inside.current?.offsetHeight ?? 0
    last.current = p
    const right = innerWidth - side - 12
    const beside = p.x + 22 + WIDTH <= right || p.x - 22 - WIDTH >= 12
    const x = p.x + 22 + WIDTH <= right ? p.x + 22 : p.x - 22 - WIDTH >= 12 ? p.x - 22 - WIDTH : Math.max(12, right - WIDTH)
    const y = Math.max(12, Math.min(innerHeight - 76 - h, beside ? p.y - 15 : p.y + 12))
    el.style.transform = `translate(${x}px, ${y}px)`
    el.dataset.side = x > p.x ? 'right' : 'left'
  })
  return (
    <div ref={ref} className="bd-pinned bd-beside">
      <motion.div
        className="bd-bubble" role="dialog" aria-label={label} initial={{ opacity: 0, scale: 0.9, filter: 'blur(6px)' }} animate={{ opacity: 1, scale: 1, filter: 'blur(0px)', ...(size && { height: size.h }) }}
        exit={{ opacity: 0, scale: 0.94, filter: 'blur(4px)', transition: { duration: 0.12 } }} transition={FLOW}
      ><div ref={inside} className="bd-measure">{children}</div></motion.div>
    </div>
  )
}

/** Enter sends, Shift and Enter make a new line. */
function Write({ hint, first, onSend }: { hint: string; first?: boolean; onSend: (text: string) => Promise<unknown> | void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (first) box.current?.focus({ preventScroll: true }) }, [first])
  useLayoutEffect(() => {
    const el = box.current!
    el.style.height = '0'
    el.style.height = `${Math.min(160, el.scrollHeight)}px`
  }, [text])
  const send = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try { await onSend(text.trim()); setText('') } catch {} // it stays, to send again
    setBusy(false)
  }
  return (
    <div className="bd-write">
      <textarea
        ref={box} rows={1} value={text} placeholder={hint} aria-label={hint} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') return
          e.stopPropagation()
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send() }
        }}
      />
      <button type="button" className="bd-send" aria-label="Send" disabled={!text.trim() || busy} onClick={send}><Icon name="send" /></button>
    </div>
  )
}

export function Composer({ on, onSend, ...at }: { camera: Camera; where: Where; side: number; on: string; onSend: (text: string) => Promise<unknown> }) {
  return <Bubble {...at} label="New comment"><p className="bd-on">On {on}</p><Write hint="What should be different?" first onSend={onSend} /></Bubble>
}

const doing = (note: Note, agent: boolean) => (note.state === 'waiting' ? (agent ? 'Next in line' : 'Waits for an agent') : note.doing ?? '')
const busy = (note: Note) => note.state === 'working' || note.state === 'waiting'
const hint = (note: Note) => (note.state === 'asks' ? 'Answer' : note.state === 'stuck' ? 'Say it differently' : 'Still not right?')
type Talk = { note: Note; agent: boolean; onReply: (text: string) => Promise<unknown>; onDrop: () => void }

/** One thread beside its pin, for when the list with all of them is closed. */
export function Thread({ note, agent, onReply, onDrop, onShow, ...at }: Talk & { camera: Camera; where: Where; side: number; /** Goes to what came out of it. */ onShow?: () => void }) {
  return (
    <Bubble {...at} label="Comment">
      <p className="bd-on">On {note.spot?.name ?? 'the whole component'}
        <button type="button" onClick={onDrop}>{note.state === 'working' ? 'Stop' : 'Remove'}</button>
      </p>
      <div className="bd-said">
        {note.said.map((s, i) => <p key={i} data-by={s.by}>{s.text}</p>)}
        <Doing note={note} agent={agent} onReply={onReply} />
        {onShow && <button type="button" className="bd-plain" onClick={onShow}>Show this version</button>}
      </div>
      {!busy(note) && <Write key={note.said.length} hint={hint(note)} first={note.state === 'asks'} onSend={onReply} />}
    </Bubble>
  )
}
function Doing({ note, agent, onReply }: Omit<Talk, 'onDrop'>) {
  const text = doing(note, agent)
  return (
    <>
      {text && <p className="bd-doing" data-state={note.state}>{note.state === 'stuck' ? text : <Words>{text}</Words>}</p>}
      {note.state === 'stuck' && <button type="button" className="bd-plain" onClick={() => void onReply(note.said.findLast((s) => s.by === 'you')!.text)}>Try again</button>}
    </>
  )
}

const ago = (at: number) => {
  const minutes = Math.round((Date.now() - at) / 60_000)
  return minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}
/** Opens the versions that didn't come from a thread. */
export const OWN = 'own'

/** Every thread, with what was said and made in it when it is open. Below them what was changed by hand, and the start. */
export function Threads({ work, slug, pictures, going, open, onOpen, onShow, onReply, onDrop, onAim, onClose }: {
  work: Work; slug: string; /** Goes up when there is a new picture. */ pictures: number; /** On its way to this one. */ going: number | null
  /** The one that is open. */ open: string | null; onOpen: (id: string | null) => void; onShow: (n: number) => void; onReply: (id: string, text: string) => Promise<unknown>; onDrop: (id: string) => void
  /** Pointing at a thread shows what it is about. */ onAim: (note: Note | null) => void; onClose: () => void
}) {
  const [, again] = useState(0)
  useEffect(() => { const t = setInterval(() => again((n) => n + 1), 30_000); return () => clearInterval(t) }, [])
  const shown = going ?? work.shown
  const ids = new Set(work.notes.map((n) => n.id))
  const [start, ...rest] = work.versions.filter((v) => !v.note || !ids.has(v.note))
  const version = (n: number) => work.versions.find((v) => v.n === n)
  const picture = (v: Version) => <Picture slug={slug} version={v} fresh={v.n === work.shown ? pictures : 0} />
  const made = (v: Version, title: string) => (
    <button type="button" className="bd-version" aria-pressed={v.n === shown} onClick={() => onShow(v.n)}>
      {picture(v)}
      <span><b>{title}</b><small><Words>{ago(v.at)}</Words>{v.n === work.kept && <em>In the code</em>}</small></span>
    </button>
  )
  const count = (n: number) => `${n} ${n === 1 ? 'version' : 'versions'}`
  const inCode = (all: Version[]) => all.some((v) => v.n === work.kept) && <em>In the code</em>
  return (
    <motion.aside
      className="bd-versions" aria-label="Threads" initial={{ opacity: 0, x: 24, filter: 'blur(6px)' }} animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
      exit={{ opacity: 0, x: 24, filter: 'blur(6px)', transition: { duration: 0.14 } }} transition={FLOW}
    >
      <header><strong>Threads</strong><button type="button" aria-label="Close" onClick={onClose}><Icon name="close" /></button></header>
      <div className="bd-rows">
        {!work.notes.length && <p className="bd-empty">Press C and click something to start one.</p>}
        <AnimatePresence initial={false} mode="popLayout">
          {[...work.notes].sort((a, b) => b.at - a.at).map((note) => {
            const all = note.versions.flatMap((n) => version(n) ?? []), last = all.at(-1), text = doing(note, work.agent)
            return (
              <Group
                key={note.id} open={open === note.id} on={all.some((v) => v.n === shown)} onOpen={(to) => onOpen(to ? note.id : null)} onAim={(to) => onAim(to ? note : null)}
                front={last && note.state === 'done' ? picture(last) : <span className="bd-front" data-state={note.state}><State state={note.state} /></span>}
                title={note.said[0]!.text}
                about={note.state === 'done' ? <><Words>{all.length ? count(all.length) : 'Nothing changed'}</Words>{inCode(all)}</> : <Words>{note.state === 'asks' ? 'Has a question for you' : note.state === 'stuck' ? 'The agent stopped' : text}</Words>}
                state={note.state}
              >
                <div className="bd-talk">
                  {note.said.map((s, i) => {
                    const v = s.version === undefined ? undefined : version(s.version)
                    if (!i) return null // it is the title already
                    return v ? <div key={i}>{made(v, s.text)}</div> : <p key={i} data-by={s.by}>{s.text}</p>
                  })}
                  {note.state === 'stuck' && <Doing note={note} agent={work.agent} onReply={(t) => onReply(note.id, t)} />}
                </div>
                {!busy(note) && <Write key={note.said.length} hint={hint(note)} first={note.state === 'asks'} onSend={(t) => onReply(note.id, t)} />}
                <p className="bd-on">On {note.spot?.name ?? 'the whole component'}<button type="button" onClick={() => onDrop(note.id)}>{note.state === 'working' ? 'Stop' : 'Remove'}</button></p>
              </Group>
            )
          })}
          {rest.length > 0 && (
            <Group key={OWN} open={open === OWN} on={rest.some((v) => v.n === shown)} onOpen={(to) => onOpen(to ? OWN : null)} front={picture(rest.at(-1)!)} title="Changed by hand" about={<><Words>{count(rest.length)}</Words>{inCode(rest)}</>}>
              <div className="bd-talk">{[...rest].reverse().map((v) => <div key={v.n}>{made(v, v.title)}</div>)}</div>
            </Group>
          )}
          {start && <Row key="start">{made(start, start.title)}</Row>}
        </AnimatePresence>
      </div>
    </motion.aside>
  )
}
function Group({ open, on, onOpen, onAim, front, title, about, state, children, ref }: {
  open: boolean; /** What is on the canvas is in here. */ on: boolean; onOpen: (to: boolean) => void; onAim?: (to: boolean) => void; front: ReactNode; title: string; about: ReactNode; state?: Note['state']; children: ReactNode; ref?: RefObject<HTMLDivElement | null>
}) {
  return (
    <Row ref={ref}>
      <section className="bd-thread" data-open={open || undefined} data-on={on || undefined} onPointerEnter={() => onAim?.(true)} onPointerLeave={() => onAim?.(false)}>
        <button type="button" className="bd-head" aria-expanded={open} onClick={() => onOpen(!open)}>
          {front}<span><b>{title}</b><small data-state={state}>{about}</small></span><Icon name="down" />
        </button>
        <AnimatePresence initial={false}>
          {open && <motion.div className="bd-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={FLOW}>{children}</motion.div>}
        </AnimatePresence>
      </section>
    </Row>
  )
}
function Row({ children, ref }: { children: ReactNode; ref?: RefObject<HTMLDivElement | null> }) {
  return <motion.div ref={ref} layout="position" initial={{ opacity: 0, y: -10, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.12 } }} transition={FLOW}>{children}</motion.div>
}

function Picture({ slug, version, fresh }: { slug: string; version: Version; fresh: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    let off = false
    void fetch(`/__breakdown/thumb?c=${slug}&n=${version.n}`).then((r) => (r.ok ? r.json() : null)).then((t: { w: number; h: number; html: string } | null) => {
      const el = ref.current
      if (!t || !el || off) return
      const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
      const z = Math.min(1, Math.max(Math.min(56 / t.w, 36 / t.h), Math.min(0.6, 20 / t.h))) // a long thin one shows its start, large enough to see
      const long = t.w * z > 56
      root.innerHTML = `<div style="position:absolute;left:${long ? '5px' : '50%'};top:50%;width:${t.w}px;height:${t.h}px;transform-origin:${long ? '0' : '50%'} 50%;transform:translate(${long ? '0' : '-50%'},-50%) scale(${z})">${t.html}</div>`
      el.dataset.on = ''
    }, () => {})
    return () => { off = true }
  }, [slug, version.n, fresh])
  return <span ref={ref} className="bd-picture" aria-hidden />
}
