/** The design tokens of a repo, as Tailwind understands them: what the project set itself, and Tailwind's own scale. */
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { __unstable__loadDesignSystem as load } from '@tailwindcss/node'
import { round, type Tokens } from '../manifest'
import type { Styles } from './styles'

export const STEPS = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 16, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 80, 96]
const DEFAULT = 4 // Tailwind's mark for what comes from its own theme

export const sized = (value: string) => {
  const m = /^(-?[\d.]+)(rem|px)$/.exec(value.trim())
  return m ? round(Number(m[1]) * (m[2] === 'rem' ? 16 : 1)) : undefined
}

export const sorted = (tokens: Tokens) => {
  for (const group of ['space', 'radius', 'text'] as const) tokens[group].sort((a, b) => a.px! - b.px!)
  return tokens
}
const none = (): Tokens => ({ space: [], radius: [], text: [], color: [], shadow: [] })

export async function readTokens(css: string, { main, three }: Styles): Promise<Tokens> {
  if (!main) return three?.tokens ?? none()
  const { theme } = await load(readFileSync(css, 'utf8'), { base: dirname(css) })
  const all = new Map([...theme.entries()].map(([key, { value, options }]) => [key, { value: String(value), own: !(options & DEFAULT) }]))
  const tokens = none()
  const step = sized(all.get('--spacing')?.value ?? '') ?? 4
  const ownStep = all.get('--spacing')?.own ?? false
  for (const n of STEPS) tokens.space.push({ name: String(n), value: `${n * step}px`, px: n * step, own: ownStep })
  for (const [key, { value, own }] of all) {
    const m = /^--(spacing|radius|text|color|shadow)-(.+)$/.exec(key)
    if (!m || m[2]!.includes('--') || m[2]!.startsWith('shadow-')) continue
    const group = m[1] === 'spacing' ? 'space' : (m[1] as keyof Tokens)
    const px = sized(value)
    if (group !== 'color' && group !== 'shadow' && px === undefined) continue // such as clamp(): it has no one size
    tokens[group].push({ name: m[2]!, value, own, ...(px !== undefined && { px }), ...(group === 'text' && { leading: all.get(`${key}--line-height`)?.value }) })
  }
  tokens.radius.unshift({ name: 'none', value: '0px', px: 0, own: false })
  tokens.radius.push({ name: 'full', value: '9999px', px: 9999, own: false })
  tokens.shadow.unshift({ name: 'none', value: 'none', own: false })
  return sorted(tokens)
}
