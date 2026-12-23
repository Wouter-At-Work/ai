import { Liquid } from 'liquid-gooey'
import { AnimatePresence, motion } from 'motion/react'
import { useLayoutEffect, useRef, useState } from 'react'
import type { Tab } from '../manifest'
import { Words } from './flow'
import { FLOW, POP } from './spring'

/** What the field under the pointer is, and where it is in the code. One label that moves along the bar. */
export function Tip({ field, title, note, held }: { field: HTMLElement | null; title: string; note: string; held: boolean }) {
  return <AnimatePresence>{field?.isConnected && <TipBox key="tip" field={field} title={title} note={note} held={held} />}</AnimatePresence>
}
function TipBox({ field, title, note }: { field: HTMLElement; title: string; note: string; held: boolean }) {
  const [at, setAt] = useState(() => place(field))
  const frame = useRef(0)
  useLayoutEffect(() => {
    // the bar may still be changing shape: stay with the field
    const until = performance.now() + 500
    const follow = () => {
      setAt((was) => { const now = place(field); return Math.abs(now.x - was.x) + Math.abs(now.y - was.y) > 0.5 ? now : was })
      if (performance.now() < until) frame.current = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame.current)
  }, [field])
  return (
    <motion.div
      className="bd-tip" style={{ bottom: at.y }} initial={{ opacity: 0, x: at.x, y: 4, scale: 0.96 }} animate={{ opacity: 1, x: at.x, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 4, scale: 0.96, transition: { duration: 0.1 } }} transition={{ ...FLOW, visualDuration: 0.2, opacity: { duration: 0.12, delay: 0.06 } }}
    >
      <div><b><Words>{title}</Words></b><small><Words>{note}</Words></small></div>
    </motion.div>
  )
}
const place = (field: HTMLElement) => {
  const r = field.getBoundingClientRect()
  const tabs = document.querySelector('.bd-tabs')?.getBoundingClientRect() // stay clear of them
  return { x: r.x + r.width / 2, y: innerHeight - Math.min(r.y, tabs?.y ?? r.y) + 10 }
}

/** The groups a part's values are in, as drops above the bar. The chosen one hangs in the bar, and one under the pointer reaches for it. */
export function Tabs({ tabs, active, changed, onPick }: { tabs: Tab[]; active: Tab; changed: Set<Tab>; onPick: (tab: Tab) => void }) {
  const [near, setNear] = useState<Tab | null>(null)
  return (
    <div className="bd-tabs" role="group" aria-label="Kind of value">
      <AnimatePresence mode="popLayout" propagate>
        {tabs.map((tab) => (
          <motion.button
            key={tab} type="button" aria-pressed={tab === active} layout="position" layoutDependency={tabs.join()} transition={FLOW}
            onClick={() => onPick(tab)} onPointerEnter={() => setNear(tab)} onPointerLeave={() => setNear(null)}
          >
            <Liquid.Item observe>
              <motion.span className="bd-drop" initial={{ y: UNDER }} animate={{ y: tab === active ? IN : tab === near ? 3 : 0 }} exit={{ y: UNDER, transition: { duration: 0.22, ease: 'easeIn' } }} transition={DROP}>
                <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { delay: 0.1 } }} exit={{ opacity: 0, transition: { duration: 0.08 } }}>{tab}</motion.span>
                <AnimatePresence>{changed.has(tab) && <motion.em aria-label="changed" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={POP} />}</AnimatePresence>
              </motion.span>
            </Liquid.Item>
          </motion.button>
        ))}
      </AnimatePresence>
    </div>
  )
}
/** How far a drop is down: hanging in the bar, or all the way behind it. */
const IN = 13, UNDER = 42
const DROP = { type: 'spring', visualDuration: 0.3, bounce: 0.3 } as const

export function Save({ count, saving, onSave }: { count: number; saving: boolean; onSave: () => void }) {
  return (
    <button type="button" className="bd-save" aria-label={count ? `Save ${count}` : 'Save'} disabled={!count || saving} onClick={onSave}>
      <motion.b initial={false} animate={{ x: count ? -11 : 0 }} transition={FLOW}>Save</motion.b>
      <AnimatePresence initial={false}>
        {count > 0 && (
          <motion.span key="count" className="bd-count" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4, transition: { duration: 0.1 } }} transition={POP}>
            <Words>{count}</Words>
          </motion.span>
        )}
      </AnimatePresence>
    </button>
  )
}

export type Message = { text: string; action?: { label: string; run: () => void }; bad?: boolean }
export function Note({ note, onClose }: { note: Message | null; onClose: () => void }) {
  return (
    <div className="bd-notes" role="status">
      <AnimatePresence>
        {note && (
          <motion.div
            key="note" className="bd-note" data-bad={note.bad || undefined} initial={{ opacity: 0, y: -16, scale: 0.94, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -12, scale: 0.96, filter: 'blur(4px)', transition: { duration: 0.16 } }} transition={FLOW}
          >
            {/* words that change into each other stay on one line */}
            {note.text.length > 80 ? <span className="bd-message">{note.text}</span> : <Words className="bd-message">{note.text}</Words>}
            {note.action && <button type="button" onClick={note.action.run}><Words>{note.action.label}</Words></button>}
            {note.bad && <button type="button" onClick={onClose}>Close</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
