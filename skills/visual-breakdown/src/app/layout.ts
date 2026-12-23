import type { Part } from '../manifest'

export type Size = { w: number; h: number }
export type Box = Size & { x: number; y: number; depth: number }
export type Line = { id: string; d: string; tip: { x: number; y: number }; dot: { x: number; y: number } }

const BESIDE = 28 // between two cards
const BELOW = 68 // between a card and the ones in it: the line and the tag of the next card
const TAG = 28 // the tag above a card
const TURN = 10 // the corners of the lines

/** A tree of cards, every card in the middle above the ones it contains. The middle top of the first card is 0, 0. */
export function layout(root: Part, sizes: Record<string, Size>) {
  const boxes: Record<string, Box> = {}
  const lines: Line[] = []
  const size = (p: Part) => sizes[p.id] ?? { w: 160, h: 120 }
  const width = (p: Part): number => Math.max(size(p).w, (p.parts ?? []).reduce((w, c, i) => w + width(c) + (i ? BESIDE : 0), 0))
  const place = (p: Part, left: number, top: number, depth: number) => {
    const kids = p.parts ?? []
    const all = kids.reduce((w, c, i) => w + width(c) + (i ? BESIDE : 0), 0)
    let x = left + (width(p) - all) / 2
    for (const c of kids) {
      place(c, x, top + size(p).h + BELOW, depth + 1)
      x += width(c) + BESIDE
    }
    const middle = (b: Box) => b.x + b.w / 2
    const first = kids[0] && boxes[kids[0].id]
    const last = kids.length ? boxes[kids.at(-1)!.id] : undefined
    const center = first && last ? (middle(first) + middle(last)) / 2 : left + width(p) / 2
    boxes[p.id] = { ...size(p), x: center - size(p).w / 2, y: top, depth }
  }
  place(root, 0, 0, 0)
  const shift = boxes[root.id]!.x + boxes[root.id]!.w / 2
  for (const b of Object.values(boxes)) b.x -= shift
  const connect = (p: Part) => {
    for (const c of p.parts ?? []) {
      const a = boxes[p.id]!, b = boxes[c.id]!
      const from = { x: a.x + a.w / 2, y: a.y + a.h + 8 }
      const to = { x: b.x + b.w / 2, y: b.y - TAG - 4 }
      const turn = to.y - 16
      const dx = to.x - from.x
      const r = Math.min(TURN, Math.abs(dx) / 2)
      const s = Math.sign(dx)
      const d = Math.abs(dx) < 1
        ? `M${from.x} ${from.y}V${to.y - 5}`
        : `M${from.x} ${from.y}V${turn - r}Q${from.x} ${turn} ${from.x + s * r} ${turn}H${to.x - s * r}Q${to.x} ${turn} ${to.x} ${turn + r}V${to.y - 5}`
      lines.push({ id: c.id, d, tip: to, dot: from })
      connect(c)
    }
  }
  connect(root)
  const all = Object.values(boxes)
  const bounds = {
    left: Math.min(...all.map((b) => b.x)), right: Math.max(...all.map((b) => b.x + b.w)),
    top: 0, bottom: Math.max(...all.map((b) => b.y + b.h)),
  }
  return { boxes, lines, bounds }
}
