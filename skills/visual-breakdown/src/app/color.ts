let context: CanvasRenderingContext2D | null = null

/** Any colour, also a variable of the current theme, as `#rrggbb`. */
export function hexOf(value: string) {
  const probe = document.createElement('i')
  probe.style.color = value
  document.querySelector('.bd-app')!.append(probe)
  const computed = getComputedStyle(probe).color
  probe.remove()
  context ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
  context.clearRect(0, 0, 1, 1)
  context.fillStyle = computed
  context.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data
  const two = (n: number) => n.toString(16).padStart(2, '0')
  return `#${two(r!)}${two(g!)}${two(b!)}${a === 255 ? '' : two(a!)}`
}
