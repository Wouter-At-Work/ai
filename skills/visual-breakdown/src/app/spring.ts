/** A critically damped spring: it goes straight to its goal, and a new goal takes over at the speed it has. */
export type Spring = { x: number; v: number; to: number }
export const spring = (x: number): Spring => ({ x, v: 0, to: x })

/** One step. Higher `pull` is quicker: at 18 it is as good as there after a quarter of a second. Says if it still moves. */
export function step(s: Spring, pull: number, dt: number, close = 0.01) {
  if (s.x === s.to && !s.v) return false
  const off = s.x - s.to
  const push = (s.v + pull * off) * dt
  const decay = Math.exp(-pull * dt)
  s.v = (s.v - pull * push) * decay
  s.x = s.to + (off + push) * decay
  if (Math.abs(s.x - s.to) < close && Math.abs(s.v) < close * 20) {
    s.x = s.to
    s.v = 0
    return false
  }
  return true
}
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The same movement for everything that Motion moves. */
export const FLOW = { type: 'spring', visualDuration: 0.26, bounce: 0 } as const
export const POP = { type: 'spring', visualDuration: 0.24, bounce: 0.25 } as const
