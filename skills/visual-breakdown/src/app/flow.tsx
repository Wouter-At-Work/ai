/** Small pieces that make the bar, the list and the messages change shape instead of jump. */
import { Liquid } from 'liquid-gooey'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { TextMorph } from 'torph/react'
import { FLOW, spring, step, still } from './spring'

/** The size its content has, also while the box around it is still on its way there. */
export function useSize() {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => {
      const { width, height } = getComputedStyle(el)
      const w = Math.ceil(parseFloat(width)), h = Math.ceil(parseFloat(height))
      if (w && h) setSize((s) => (s?.w === w && s.h === h ? s : { w, h }))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])
  return [ref, size] as const
}

const HERE = { opacity: 1, scale: 1, filter: 'blur(0px)' }

/** Text that morphs into the next one, letter by letter. What the two share stays, and figures roll. */
export function Words({ children, className }: { children: string | number; className?: string }) {
  return <TextMorph className={`bd-words ${className ?? ''}`}>{children}</TextMorph>
}

/** A width that follows a goal that itself still moves (a word that is morphing), without running past it. */
function useGlide(to = 0) {
  const el = useRef<HTMLDivElement>(null)
  const s = useRef(spring(0)).current
  const [grown, setGrown] = useState(false) // what is above rises out of it, so it has to be there first
  const running = useRef(0)
  useEffect(() => {
    s.to = to
    const show = () => { el.current?.style.setProperty('--bd-w', `${s.x}px`) }
    if (still()) s.x = to, s.v = 0
    show()
    if (to && s.x === to) setGrown(true)
    if (running.current || s.x === to) return
    let last = performance.now()
    const tick = (now: number) => {
      const busy = step(s, 20, Math.min(0.05, Math.max(0, (now - last) / 1000)))
      last = now
      if (s.x > s.to * 0.85) setGrown(true)
      setTimeout(show) // between two frames: the liquid measures it before the next one is painted, whichever loop runs first
      running.current = busy ? requestAnimationFrame(tick) : 0
    }
    running.current = requestAnimationFrame(tick)
  }, [to])
  useEffect(() => () => { cancelAnimationFrame(running.current); running.current = 0 }, [])
  return [el, grown] as const
}

/** Blurs the shapes, so near ones run together, and cuts them out sharp again: once as the surface, and once 1 px wider as its edge. */
const cut = (from: string, at: number, to: string) => `<feColorMatrix in="${from}" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 12.5 ${at}" result="${to}"/>`
const GOO = `<feGaussianBlur in="SourceGraphic" stdDeviation="5" result="soft"/>${cut('soft', -5.75, 'shape')}${cut('soft', -4.76, 'wide')}
  <feFlood style="flood-color: var(--bd-edge)"/><feComposite in2="wide" operator="in"/><feComposite in2="shape" operator="out" result="edge"/>
  <feMerge><feMergeNode in="edge"/><feMergeNode in="shape"/></feMerge>`

/** An island in the bar: grows out of nothing, and takes the width of what is in it. What is `above` it melts into it where they touch. */
export function Island({ children, className, above }: { children: ReactNode; className: string; above?: ReactNode }) {
  const [ref, size] = useSize()
  const [box, grown] = useGlide(useIsPresent() ? size?.w : 0)
  return (
    <motion.div
      ref={box} className="bd-island" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.34 } }} transition={{ duration: 0.16 }}
    >
      <Liquid className="bd-liquid" blur={5} fill="var(--bd-card)" filter={GOO} shadow="0 1px 2px var(--bd-shade-near), 0 4px 12px var(--bd-shade-far)">
        <AnimatePresence propagate>{grown && above}</AnimatePresence>
        {/* the blur rounds the corners further: 7 comes out as the 12 of the rest of the bar */}
        <Liquid.Item observe radius={7}><div className="bd-hold"><div ref={ref} className={className}>{children}</div></div></Liquid.Item>
      </Liquid>
    </motion.div>
  )
}

/** One thing in a row that slides to its new place, or fades in and out. */
export function Item({ children, after = 0, watch, ref }: { children: ReactNode; after?: number; watch: string; ref?: React.Ref<HTMLDivElement> }) {
  return (
    <motion.div
      ref={ref} className="bd-item" layout="position" layoutDependency={watch}
      initial={{ opacity: 0, scale: 0.9, filter: 'blur(3px)' }} animate={{ ...HERE, transition: { ...FLOW, delay: after } }}
      exit={{ opacity: 0, scale: 0.9, filter: 'blur(3px)', transition: { duration: 0.1 } }} transition={FLOW}
    >
      {children}
    </motion.div>
  )
}
