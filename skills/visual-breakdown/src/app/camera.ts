import { still } from './spring'

/** The point of the canvas in the middle of the window, and how large it is shown. */
export type View = { x: number; y: number; z: number }
const curve = (from: number, to: number, speed: number, pull: number) => {
  const off = from - to
  return (t: number) => to + (off + (speed + pull * off) * t) * Math.exp(-pull * t)
}

/**
 * Moves the canvas. A move is worked out in advance and handed to the browser, so it stays smooth while the page is busy
 * and the text stays sharp. A new goal takes over from wherever it is, at the speed it has.
 */
export class Camera {
  goal: View = { x: 0, y: 0, z: 3 }
  /** It shows everything, or it went to the chosen part. Null once somebody has moved it. */
  fitted: 'all' | 'part' | null = null
  private world: HTMLElement | null = null
  private ground: HTMLElement | null = null
  private paved = { left: 0, top: 0, right: 0, bottom: 0 }
  private move: { animations: Animation[]; at: (t: number) => View } | null = null
  onZoom: (z: number) => void = () => {}

  attach(world: HTMLElement | null, ground: HTMLElement | null) {
    this.world = world
    this.ground = ground
    this.draw()
  }
  /**
   * Lays the dots where the window looks, also on its way there. A floor as large as the whole canvas is more than the
   * browser can draw in time: then pieces of an earlier size stay on the screen.
   */
  private pave(views: View[]) {
    const seen = (edge: number) => {
      const all = views.map(({ x, y, z }) => ({ x, y, w: innerWidth / 2 / z * edge, h: innerHeight / 2 / z * edge }))
      return { left: Math.min(...all.map((r) => r.x - r.w)), right: Math.max(...all.map((r) => r.x + r.w)), top: Math.min(...all.map((r) => r.y - r.h)), bottom: Math.max(...all.map((r) => r.y + r.h)) }
    }
    const now = seen(1.02), old = this.paved
    const large = (old.right - old.left) * (old.bottom - old.top) > 9 * (now.right - now.left) * (now.bottom - now.top)
    if (!this.ground || (!large && now.left >= old.left && now.right <= old.right && now.top >= old.top && now.bottom <= old.bottom)) return
    const { left, right, top, bottom } = seen(1.5)
    const snap = (n: number, to: (n: number) => number) => to(n / 24) * 24 + 12
    this.paved = { left: snap(left, Math.floor) - 24, top: snap(top, Math.floor) - 24, right: snap(right, Math.ceil), bottom: snap(bottom, Math.ceil) }
    const box = { left: this.paved.left, top: this.paved.top, width: this.paved.right - this.paved.left, height: this.paved.bottom - this.paved.top }
    for (const [side, n] of Object.entries(box)) this.ground.style.setProperty(`--bd-${side}`, `${n}px`)
  }
  private css({ x, y, z }: View) {
    return `translate(${innerWidth / 2 - x * z}px, ${innerHeight / 2 - y * z}px) scale(${z})`
  }
  draw = () => {
    this.pave([this.view(), this.goal])
    for (const el of [this.world, this.ground]) if (el) el.style.transform = this.css(this.goal)
  }
  private time() {
    const main = this.move?.animations[0]
    const t = main?.playState === 'running' ? main.currentTime : null
    return t === null ? null : Number(t) / 1000
  }
  view(): View {
    const t = this.time()
    return t === null ? this.goal : this.move!.at(t)
  }
  private speed(): View {
    const t = this.time()
    if (t === null) return { x: 0, y: 0, z: 0 }
    const a = this.move!.at(t), b = this.move!.at(t + 0.004)
    return { x: (b.x - a.x) / 0.004, y: (b.y - a.y) / 0.004, z: Math.log(b.z / a.z) / 0.004 }
  }
  jump(to: View) {
    this.move?.animations.forEach((a) => a.cancel())
    this.fitted = null
    this.move = null
    this.goal = { ...to }
    this.draw()
    this.onZoom(to.z)
  }
  /** `pin` is a point in the window, from its middle, that has to stay where it is while the size changes. */
  glide(to: View, { pull = 13, pin, speed = this.speed() }: { pull?: number; pin?: { x: number; y: number }; speed?: View } = {}) {
    if (still() || !this.world) return this.jump(to)
    const from = this.view()
    const z = curve(Math.log(from.z), Math.log(to.z), speed.z, pull)
    let x = curve(from.x, to.x, speed.x, pull), y = curve(from.y, to.y, speed.y, pull)
    if (pin) {
      // the canvas point under the pointer, now and at the end; they differ when an earlier move was still going on
      const wx = curve(from.x + pin.x / from.z, to.x + pin.x / to.z, 0, pull), wy = curve(from.y + pin.y / from.z, to.y + pin.y / to.z, 0, pull)
      x = (t) => wx(t) - pin.x / Math.exp(z(t))
      y = (t) => wy(t) - pin.y / Math.exp(z(t))
    }
    const at = (t: number) => ({ x: x(t), y: y(t), z: Math.exp(z(t)) })
    const seconds = 10 / pull
    const count = Math.ceil(seconds * 60)
    const frames = Array.from({ length: count + 1 }, (_, i) => ({ transform: this.css(i === count ? to : at((i / count) * seconds)) }))
    const old = this.move?.animations
    this.fitted = null
    this.goal = { ...to }
    this.draw()
    this.pave([0, 0.03, 0.08, 0.16, 0.3, 1].map((part) => at(part * seconds)))
    this.move = { animations: [this.world, this.ground!].map((el) => el.animate(frames, { duration: seconds * 1000 })), at }
    old?.forEach((a) => a.cancel())
    this.onZoom(to.z)
  }
  zoomAt(z: number, px = innerWidth / 2, py = innerHeight / 2, smooth = true) {
    const from = smooth ? this.goal : this.view()
    const next = Math.min(8, Math.max(0.25, z))
    const pin = { x: px - innerWidth / 2, y: py - innerHeight / 2 }
    const to = { x: from.x + pin.x / from.z - pin.x / next, y: from.y + pin.y / from.z - pin.y / next, z: next }
    if (smooth) this.glide(to, { pin, pull: 18 })
    else this.jump(to)
  }
  pan(dx: number, dy: number, smooth = false) {
    const from = smooth ? this.goal : this.view()
    const to = { x: from.x - dx / from.z, y: from.y - dy / from.z, z: from.z }
    if (smooth) this.glide(to, { pull: 20 })
    else this.jump(to)
  }
  /** Lets go of the canvas while it moves, in pixels per second. */
  fling(vx: number, vy: number) {
    const { x, y, z } = this.goal
    const pull = 7
    this.glide({ x: x - vx / z / pull, y: y - vy / z / pull, z }, { pull, speed: { x: -vx / z, y: -vy / z, z: 0 } })
  }
}
