/** The code of a repo as something with values in it: read them, mark the elements they are on, and put other ones in their place. */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { classOf, groupOf, HEX, pixels, round, type Disk, type Group, type Kind, type Setting, type Tokens, type Value, type Values } from '../manifest'
import { analyse, UTILITIES, type Analysis } from './analyse'
import type { Shown } from './history'

/** What the end of a class means: `[7px]`, `md`, `ink-2`. Undefined when it is something else: `text-center` is no size. */
function parse(end: string, group: Group, tokens: Tokens): Setting | undefined {
  const free = /^\[(.+)\]$/.exec(end)?.[1]
  if (free !== undefined) {
    if (group === 'color') return HEX.test(free) ? free : undefined
    const px = /^(\d+(?:\.\d+)?)px$/.exec(free)
    return px && group !== 'shadow' ? Number(px[1]) : undefined
  }
  if (tokens[group].some((t) => t.name === end)) return end
  return group === 'space' && /^\d+(\.\d+)?$/.test(end) ? end : undefined
}

const LABELS: Record<Kind, string> = {
  corners: 'Corners', space: 'Space inside', 'space-x': 'Space left and right', 'space-y': 'Space above and below', 'space-left': 'Space on the left', 'space-right': 'Space on the right',
  'space-top': 'Space at the top', 'space-bottom': 'Space at the bottom', gap: 'Space between', height: 'Height', width: 'Width', text: 'Text size', fill: 'Colour', ink: 'Text colour', line: 'Border colour', shadow: 'Shadow',
  stiffness: 'Stiffness', damping: 'Damping', time: 'Time', dot: 'Size', pitch: 'Step', number: 'Number',
}
const SIDES: Record<string, string> = { t: 'at the top', b: 'at the bottom', l: 'on the left', r: 'on the right' }
/** From and to which size it can go. Large ones get more room and larger steps. */
function range(kind: Kind, now: number) {
  const most = { corners: 48, text: 48, height: 80, width: 80 }[kind as string] ?? 40
  const max = now <= most ? most : Math.ceil((now * 1.8) / 10) * 10
  return { min: kind === 'text' ? 6 : kind === 'height' || kind === 'width' ? 2 : 0, max, step: now > 160 ? 10 : 1 }
}
function numberRange(kind: Kind, now: number) {
  const n = Math.abs(now)
  const step = n >= 100 ? 10 : n >= 4 || (Number.isInteger(now) && n) ? 1 : 0.05
  const max = n < 1 ? 2 : round(Math.max(n * 5, 10))
  return { min: now < 0 ? -max : kind === 'time' ? 0 : step, max, step } // zero would make a loop that never ends out of some sizes
}

type Read = Pick<Disk, 'elements' | 'defs' | 'values' | 'stamps'>

export class Source {
  /** Files that come from another version than what is on the disk. */
  shown: Shown | null = null
  private last: { path: string; before: Uint8Array | null; after: Uint8Array | null }[] | null = null
  private known = new Map<string, { code: string; analysis: Analysis }>()
  private keys = new Map<string, string>()

  constructor(readonly repo: string) {}

  /** Short, and the same for as long as the server runs. */
  private key(file: string) {
    if (!this.keys.has(file)) this.keys.set(file, `f${this.keys.size}`)
    return this.keys.get(file)!
  }
  private look(file: string, code: string) {
    const known = this.known.get(file)
    if (known?.code === code) return known.analysis
    const analysis = analyse(code, file)
    this.known.set(file, { code, analysis })
    return analysis
  }
  place = (file: string) => join(this.shown?.files.has(file) ? this.shown.dir : this.repo, file)
  private text = (file: string) => readFileSync(this.place(file), 'utf8')

  /** The same code, with a mark on every element, so that it can be found on the page. */
  mark(file: string, code: string) {
    const key = this.key(file)
    let out = code
    for (const { id, at } of [...this.look(file, code).elements].sort((a, b) => b.at - a.at)) out = `${out.slice(0, at)} data-bd="${key}-${id}"${out.slice(at)}`
    return out
  }

  /** Everything that these files say about a component. */
  read(files: string[], tokens: Tokens): Read {
    const out: Read = { elements: {}, defs: {}, values: {}, stamps: {} }
    const all = files.map((file) => {
      const code = this.text(file)
      out.stamps[file] = String(Bun.hash(code))
      return { file, key: this.key(file), analysis: this.look(file, code) }
    })
    for (const { file, key, analysis } of all)
      for (const { id, line, component, top, tag, name } of analysis.elements) out.elements[`${key}-${id}`] = { id: `${key}-${id}`, file, line, component, top, tag, name, values: [] }
    /** The elements that a component starts with, also when that is another component. */
    const starts = (name: string, takes: boolean, depth = 0): string[] => all.flatMap(({ key, analysis }) => {
      const own = analysis.elements.filter((e) => e.component === name && (takes ? e.takes : e.top)).map((e) => `${key}-${e.id}`)
      return own.length || depth > 4 ? own : (analysis.tops[name]?.uses ?? []).flatMap((n) => starts(n, takes, depth + 1))
    })
    const add = (value: Value, setting: Setting) => {
      if (!value.on.length) return
      out.defs[value.id] = value
      out.values[value.id] = setting
      for (const id of value.on) out.elements[id]?.values.push(value.id)
    }
    const tailwind = tokens.space.length > 0 // without it `p-4` can mean anything
    for (const { file, key, analysis } of all) {
      for (const c of tailwind ? analysis.classes : []) {
        const read = this.meaning(c.utility, c.end_, tokens)
        if (!read) continue
        const { kind, setting } = read
        const on = [...new Set([...c.on.map((id) => `${key}-${id}`), ...c.uses.flatMap((name) => starts(name, true))])]
        const side = c.utility.includes('-') ? { 'gap-x': 'left to right', 'gap-y': 'top to bottom' }[c.utility] : SIDES[c.utility.split('-')[1] ?? '']
        const label = [`${LABELS[kind]}${side ? ` ${side}` : ''}`, c.when && `when ${c.when}`].filter(Boolean).join(', ')
        add({ id: `${key}-${c.id}`, kind, label, ...range(kind, pixels(setting, groupOf(kind), tokens)), file, line: c.line, on, utility: c.utility, ...(c.variant && { variant: c.variant }) }, setting)
      }
      for (const n of analysis.numbers) {
        const on = [...new Set([...n.on.map((id) => `${key}-${id}`), ...n.uses.flatMap((name) => starts(name, false))])]
        add({ id: `${key}-${n.id}`, kind: n.kind, label: n.label, ...numberRange(n.kind, n.value), file, line: n.line, on }, n.value)
      }
      // Something with a colour or corners can get a shadow
      if (tailwind) for (const { id, classes, line } of analysis.elements) {
        const mine = out.elements[`${key}-${id}`]!.values.map((v) => out.defs[v]!)
        if (classes !== undefined && mine.some((v) => v.kind === 'fill') && !mine.some((v) => v.kind === 'shadow'))
          add({ id: `${key}-s${id}`, kind: 'shadow', label: 'Shadow', min: 0, max: 0, step: 1, file, line, on: [`${key}-${id}`], utility: 'shadow', optional: true }, '')
      }
    }
    return out
  }
  private meaning(utility: string, end: string, tokens: Tokens): { kind: Kind; setting: Setting } | null {
    for (const kind of utility === 'text' ? (['text', 'ink'] as const) : [UTILITIES[utility]!]) {
      const setting = parse(end, groupOf(kind)!, tokens)
      if (setting !== undefined) return { kind, setting }
    }
    return null
  }

  /** The text of a file with other values in it. */
  apply(file: string, code: string, values: Values, defs: Record<string, Value>) {
    const key = this.key(file), { classes, numbers, elements } = this.look(file, code)
    const edits: { start: number; end: number; to: string }[] = []
    for (const [id, to] of Object.entries(values)) {
      const def = defs[id]
      if (def?.file !== file) continue
      const own = id.slice(key.length + 1)
      if (def.optional) {
        const at = elements.find((e) => `s${e.id}` === own)?.classes
        if (at === undefined) throw new Error(`${def.label} has no place in ${file} any more`)
        if (to !== '') edits.push({ start: at, end: at, to: ` ${classOf(def, to)}` })
        continue
      }
      const hit = def.utility ? classes.find((c) => c.id === own && c.utility === def.utility) : numbers.find((n) => n.id === own)
      if (!hit) throw new Error(`${def.label} isn't in ${file} any more`)
      edits.push({ start: hit.start, end: hit.end, to: def.utility ? classOf(def, to) : String(to) })
    }
    let out = code
    for (const { start, end, to } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + to + out.slice(end)
    return out
  }

  /** The new text of every file that these values are in. */
  change(changes: Values, now: Pick<Disk, 'defs'>) {
    const next = new Map<string, string>()
    for (const file of new Set(Object.keys(changes).map((id) => now.defs[id]!.file))) {
      const before = this.text(file)
      const after = this.apply(file, before, changes, now.defs)
      // What is written has to be there when it is read again
      const was = analyse(before, file), is = analyse(after, file)
      if (was.elements.length !== is.elements.length || was.numbers.length !== is.numbers.length) throw new Error(`the code of ${file} would become something else`)
      if (after !== before) next.set(file, after)
    }
    return next
  }

  /** Writes these files in the real code. Null takes one away. */
  write(files: Map<string, Uint8Array | null>) {
    const next = [...files].map(([file, after]) => {
      const path = join(this.repo, file)
      return { path, before: existsSync(path) ? new Uint8Array(readFileSync(path)) : null, after }
    })
    for (const { path, after } of next) replace(path, after)
    this.last = next
    return next.map((f) => relative(this.repo, f.path))
  }

  /** Puts back the exact text from before the last save, unless the file was changed after it. */
  undo() {
    const last = this.last
    if (!last) throw new Error('Nothing to undo')
    if (last.some((f) => !same(existsSync(f.path) ? readFileSync(f.path) : null, f.after))) throw new Error('The file was changed after the save, so it was left alone')
    for (const { path, before } of last) replace(path, before)
    this.last = null
    return last.map((f) => relative(this.repo, f.path))
  }
}

const same = (a: Uint8Array | null, b: Uint8Array | null) => (a && b ? Buffer.compare(a, b) === 0 : a === b)
function replace(path: string, text: Uint8Array | null) {
  if (!text) return rmSync(path, { force: true })
  const temporary = `${path}.breakdown-tmp`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(temporary, text, existsSync(path) ? { mode: statSync(path).mode } : {})
  renameSync(temporary, path)
}
