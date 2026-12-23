/** Finds the styles a repo starts with, and which Tailwind makes them: 4, 3 or none. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import type { AcceptedPlugin } from 'postcss'
import type { Token, Tokens } from '../manifest'
import { STEPS, sized, sorted } from './tokens'

export type Styles = {
  /** The stylesheet with Tailwind 4 in it. */
  main?: string
  /** What the entry of the app imports besides that, in its order. */
  before: string[]; after: string[]
  /** Tailwind 3 runs from the repo itself, with its own config. */
  three?: { plugins: AcceptedPlugin[]; tokens: Tokens }
}
type Find = (id: string, from: string) => string | undefined

const SHEET = /\.(css|scss|sass)$/
const read = (file: string) => { try { return readFileSync(file, 'utf8') } catch { return '' } }
const isFour = (text: string) => /@import\s+(url\()?['"]tailwindcss/.test(text)
const isThree = (text: string) => /@tailwind\s+(base|components|utilities)/.test(text)
const depth = (file: string) => file.split('/').length

/** `look` also searches the folders of versions, for classes that are only there. */
export function findStyles(repo: string, glob: (pattern: string) => string[], find: Find, look: string[]): Styles {
  const config = ['js', 'cjs', 'mjs', 'ts'].map((e) => join(repo, `tailwind.config.${e}`)).find(existsSync)
  const sheets = glob('**/*.{css,scss,sass}').map((f) => join(repo, f)).sort((a, b) => depth(a) - depth(b))
  const html = /<script[^>]+src=["']\/?([^"']+\.[jt]sx?)["']/.exec(read(join(repo, 'index.html')))?.[1]
  const entries = [...(html ? [join(repo, html)] : []), ...glob('**/{main,index,App,app,application,_app,__root,root,layout}.{tsx,jsx,ts,js}').filter((f) => f.replace(/\([^)]+\)\//g, '').split('/').length <= 3).map((f) => join(repo, f)).sort((a, b) => depth(a) - depth(b))]
  const used = [...new Set(entries.flatMap((file) => [...read(file).matchAll(/^import\s+(?:\w+\s+from\s+)?['"]([^'"]+?\.(?:css|scss|sass))(?:\?url)?['"]/gm)].flatMap(([, id]) => find(id!, file) ?? [])))].filter((f) => !/\.module\.\w+$/.test(f))

  const four = used.find((f) => isFour(read(f))) ?? sheets.find((f) => isFour(read(f)))
  if (four) {
    const at = used.indexOf(four)
    return { main: four, before: used.slice(0, Math.max(0, at)), after: used.slice(at + 1) }
  }
  const old = used.find((f) => isThree(read(f))) ?? sheets.find((f) => isThree(read(f)))
  const three = old && config ? threeOf(repo, config, look) : undefined
  return { before: [], after: three && !used.includes(old!) ? [old!, ...used] : used, ...(three && { three }) }
}

/** The styles of the page, as one file that imports all of them. */
export function writeStyles(file: string, project: string, { before, after }: Styles) {
  writeFileSync(file, [...before, project, ...after].filter((f) => SHEET.test(f)).map((f) => `import ${JSON.stringify(f)}\n`).join(''))
}

function threeOf(repo: string, file: string, look: string[]): Styles['three'] {
  const from = createRequire(join(repo, 'package.json'))
  try {
    const own = from('tailwindcss/loadConfig')(file), resolved = from('tailwindcss/resolveConfig')
    const content = Array.isArray(own.content) ? own.content : own.content?.files ?? []
    // its paths count from the folder of the repo, not from here
    const files = content.map((c: unknown) => (typeof c === 'string' ? `${c.startsWith('!') ? '!' : ''}${resolve(own.content?.relative ? dirname(file) : repo, c.replace(/^!/, ''))}` : c))
    const plugin = from('tailwindcss')({ ...own, content: { ...(Array.isArray(own.content) ? {} : own.content), relative: false, files: [...files, ...look.map((dir) => `${dir}/**/*.{tsx,jsx,ts,js}`), '!**/node_modules/**'] } })
    // `p-4` isn't Tailwind's when its classes have a prefix, and those with one aren't understood here
    return { plugins: [plugin], tokens: own.prefix ? { space: [], radius: [], text: [], color: [], shadow: [] } : tokensOf(resolved(own).theme, resolved({ content: [] }).theme) }
  } catch (error) {
    console.error(`Tailwind 3 can't be started from ${repo}: ${(error as Error).message}`)
  }
}

function tokensOf(theme: any, usual: any): Tokens {
  const flat = (of: any, start = ''): [string, string][] => Object.entries(of ?? {}).flatMap(([key, value]) => {
    const name = key === 'DEFAULT' ? start : start ? `${start}-${key}` : key
    if (typeof value === 'function') return flat({ [key]: (value as any)({}) }, start)
    if (Array.isArray(value)) return [[name, typeof value[1] === 'object' || typeof value[0] !== 'string' ? String(value[0]) : value.join(', ')] as [string, string]]
    return value && typeof value === 'object' ? flat(value, name) : [[name, String(value).replace(/\s*\/\s*<alpha-value>/, '')] as [string, string]]
  })
  const group = (key: string): Token[] => {
    const was = new Map(flat(usual[key]))
    return flat(theme[key]).filter(([name]) => name).map(([name, value]) => ({ name, value, own: was.get(name) !== value }))
  }
  const sizes = (key: string) => group(key).flatMap((t) => { const px = sized(t.value); return px === undefined ? [] : [{ ...t, px }] })
  return sorted({
    space: sizes('spacing').filter((t) => t.own || STEPS.includes(Number(t.name)) || t.name === 'px'),
    radius: sizes('borderRadius'), text: sizes('fontSize').map((t) => { const more = theme.fontSize[t.name]?.[1]; return { ...t, leading: typeof more === 'string' ? more : more?.lineHeight } }),
    color: group('colors'), shadow: group('boxShadow'),
  })
}
