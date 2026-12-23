/**
 * Reads one file of a component: which elements it has, and every class and number in it that can be changed, with the
 * exact place in the text. The file itself stays as it is: the marks on the elements are only in what the browser gets.
 */
import { parseAst } from 'vite'
import type { Kind } from '../manifest'

type Node = { type: string; start: number; end: number; parent?: Node; [key: string]: any }

/** Which kind of value a class is. `text` can be a size or a colour: that is for the tokens to say. */
export const UTILITIES: Record<string, Kind> = {
  rounded: 'corners', p: 'space', px: 'space-x', py: 'space-y', pl: 'space-left', pr: 'space-right', pt: 'space-top', pb: 'space-bottom', ps: 'space-left', pe: 'space-right',
  gap: 'gap', 'gap-x': 'gap', 'gap-y': 'gap', h: 'height', w: 'width', size: 'height', bg: 'fill', text: 'text', border: 'line', shadow: 'shadow',
}
const CLASS = new RegExp(`^((?:sm|md|lg|xl):)?(${Object.keys(UTILITIES).sort((a, b) => b.length - a.length).join('|')})-(\\[[^\\]\\s]+\\]|[\\w.-]+)$`)

export type RawClass = { id: string; start: number; end: number; utility: string; variant: string; end_: string; when: string; line: number; on: string[]; uses: string[] }
export type RawNumber = { id: string; start: number; end: number; value: number; kind: Kind; label: string; line: number; on: string[]; uses: string[] }
export type RawElement = { id: string; at: number; line: number; component: string; top: boolean; tag: string; name?: string; /** The end of its first text with classes. */ classes?: number; takes: boolean }
export type Analysis = {
  elements: RawElement[]; classes: RawClass[]; numbers: RawNumber[]
  /** What every component in this file starts with: its own elements, and other components. */
  tops: Record<string, { on: string[]; uses: string[] }>
}

const MOTION = /^(stiffness|damping|duration|visualDuration|delay|bounce|mass|stagger|staggerChildren|delayChildren)$/
const SKIP = new Set(['node', 'type', 'start', 'end', 'parent', 'range', 'loc'])
const NOT_SHOWN = new Set(['style', 'script', 'link', 'title', 'meta', 'br', 'source', 'template', 'noscript', 'html', 'head', 'body'])
const EMPTY_NAMES = new Set(['ref', 'el', 'node', 'root', 'container', 'refs', 'element', 'wrapper', 'box', 'props', 'children', 'x', 'v', 'item', 'i', 't', 'n', 's', 'value'])

function* below(node: Node): Generator<Node> {
  for (const key in node) {
    if (SKIP.has(key)) continue
    const child = node[key]
    if (Array.isArray(child)) { for (const c of child) if (c && typeof c.type === 'string') yield c }
    else if (child && typeof child.type === 'string') yield child
  }
}
function visit(node: Node, see: (node: Node) => void | false) {
  if (see(node) === false) return
  for (const child of below(node)) visit(child, see)
}
const isFunction = (n: Node) => n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression'
/** `countText` and `COUNT_TEXT` are "Count text". */
export const words = (name: string) => {
  const text = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase()
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const single = (name: string) => name.replace(/ies$/i, 'y').replace(/(ss|us|is)$|(?<=[a-z])s$/i, '$1')
const open = (n: Node | null | undefined): Node | null => (!n ? null : /^(TSAsExpression|TSSatisfiesExpression|TSNonNullExpression|ParenthesizedExpression|ChainExpression)$/.test(n.type) ? open(n.expression) : n)

export function analyse(code: string, file: string): Analysis {
  const ast = parseAst(code, { lang: file.endsWith('.jsx') ? 'jsx' : 'tsx' }) as unknown as Node
  const lines: number[] = [0]
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) lines.push(i + 1)
  const lineOf = (at: number) => { let a = 0, b = lines.length; while (b - a > 1) { const m = (a + b) >> 1; if (lines[m]! <= at) a = m; else b = m } return a + 1 }
  const lineText = (line: number) => code.slice(lines[line - 1], lines[line] ?? code.length)

  // First once over everything: who is inside what, and what the names stand for
  const consts = new Map<string, Node[]>()
  const packages = new Set<string>()
  /** Names that hold a tag or a component that is only chosen here: `const Comp = asChild ? Slot : 'button'`, `{ as: Tag = 'div' }`. With the tag it usually is. */
  const chosen = new Map<string, string>()
  const usual = (node: Node | null | undefined): string => { let tag = ''; if (node) visit(node, (n) => { if (isFunction(n)) return false; if (n.type === 'Literal' && /^[a-z][a-z\d]*$/.test(String(n.value)) && n.parent?.type !== 'BinaryExpression') tag ||= n.value }); return tag }
  const jsx: Node[] = []
  const numbers: Node[] = []
  const names: Node[] = []
  visit(ast, (node) => {
    for (const child of below(node)) child.parent = node
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init) consts.set(node.id.name, [...(consts.get(node.id.name) ?? []), node])
    else if (node.type === 'FunctionDeclaration' && node.id) consts.set(node.id.name, [...(consts.get(node.id.name) ?? []), node])
    else if (node.type === 'ImportDeclaration' && !/^(\.|@\/|~|#|@repo\/)/.test(node.source.value)) for (const s of node.specifiers) packages.add(s.local.name)
    else if (node.type === 'JSXElement') jsx.push(node)
    else if (node.type === 'Literal' && typeof node.value === 'number') numbers.push(node)
    else if (node.type === 'Identifier') names.push(node)
  })
  visit(ast, (node) => {
    if (node.type === 'ObjectPattern') for (const p of node.properties) {
      const to = p.value?.type === 'AssignmentPattern' ? p.value.left : p.value
      if (to?.type === 'Identifier' && /^[A-Z]/.test(to.name)) chosen.set(to.name, usual(p.value.right))
    }
    if (node.type !== 'VariableDeclarator' || node.id.type !== 'Identifier' || !/^[A-Z]/.test(node.id.name) || !node.init || isFunction(node.init)) return
    for (let at = node.parent; at; at = at.parent) if (isFunction(at)) { chosen.set(node.id.name, usual(node.init)); break }
  })
  const up = function* (node: Node) { for (let at = node.parent; at; at = at.parent) yield at }
  /** The name of the component a piece of code is in. */
  const componentAt = (node: Node): { name: string; node: Node | null } => {
    for (const at of up(node)) if (isFunction(at)) {
      let name: string | undefined = at.id?.name
      for (let p = at.parent; !name && p && !isFunction(p) && p.type !== 'BlockStatement'; p = p.parent) if (p.type === 'VariableDeclarator') name = p.id.name
      if (name && /^[A-Z]/.test(name)) return { name, node: at }
      if (at.parent?.type === 'ExportDefaultDeclaration') return { name: words(file.split('/').pop()!.replace(/\.\w+$/, '')).replace(/ (\w)/g, (_, c) => c.toUpperCase()), node: at }
    }
    return { name: '', node: null }
  }
  const nameOf = (n: Node): string => (n.type === 'JSXMemberExpression' ? `${nameOf(n.object)}.${n.property.name}` : n.type === 'JSXNamespacedName' ? '' : n.name)
  const attribute = (el: Node, name: string): Node | undefined => el.openingElement.attributes.find((a: Node) => a.type === 'JSXAttribute' && a.name.name === name)
  const content = (a: Node | undefined): Node | null => open(a?.value?.type === 'JSXExpressionContainer' ? a.value.expression : a?.value)
  /** Written in this repo, so its elements are marked in its own file. */
  const isOwn = (tag: string) => /^[A-Z]/.test(tag) && !packages.has(tag.split('.')[0]!) && !chosen.has(tag.split('.')[0]!) && !/\.(Provider|Consumer)$/.test(tag) && tag !== 'Fragment'

  const elements: RawElement[] = []
  const marked = new Map<Node, RawElement>()
  const refs = new Map<string, string[]>()
  const tops: Analysis['tops'] = {}
  for (const el of jsx) {
    const tag = nameOf(el.openingElement.name)
    const host = /^[a-z]/.test(tag) && !NOT_SHOWN.has(tag)
    const own = isOwn(tag)
    const foreign = !own && /^[A-Z]|\./.test(tag) && Boolean(attribute(el, 'className') ?? attribute(el, 'style'))
    let inSvg = false, outer = false, kept = false, list: string | undefined
    for (const at of up(el)) {
      if (at.type === 'JSXElement') {
        const name = nameOf(at.openingElement.name)
        if (name === 'svg') inSvg = true
        if (marked.has(at) || isOwn(name)) outer = true
      }
      if (at.type === 'VariableDeclarator') kept = true // it only comes back somewhere in there
      if (!outer && !kept && !list && at.type === 'CallExpression' && open(at.callee)?.property?.name === 'map') list = listName(open(at.callee)!.object)
      if (isFunction(at) && componentAt(el).node === at) break
    }
    if (inSvg) continue
    const { name: component } = componentAt(el)
    if (own) {
      if (!outer) (tops[component] ??= { on: [], uses: [] }).uses.push(tag)
      continue
    }
    if (!host && !foreign) continue
    const id = `${elements.length}`
    const ref = content(attribute(el, 'ref'))
    if (ref?.type === 'Identifier') refs.set(ref.name, [...(refs.get(ref.name) ?? []), id])
    // `props.spread` may hold a mark of somewhere else, so this one comes last
    const last = el.openingElement.attributes.at(-1) ?? el.openingElement.typeArguments ?? el.openingElement.typeParameters ?? el.openingElement.name
    const raw: RawElement = { id, at: last.end, line: lineOf(el.start), component, top: !outer, tag: chosen.get(tag) || tag.replace(/^(motion|m)\./, ''), name: called(el, list, ref), takes: false }
    if (!outer) (tops[component] ??= { on: [], uses: [] }).on.push(id)
    elements.push(raw)
    marked.set(el, raw)
  }
  function listName(node: Node): string | undefined {
    const n = open(node)
    if (!n) return
    if (n.type === 'Identifier') return n.name
    if (n.type === 'MemberExpression') return n.computed ? listName(n.object) : n.property.name
    if (n.type === 'CallExpression') {
      const callee = open(n.callee)!
      return callee.object?.name === 'Object' || callee.object?.name === 'Array' ? n.arguments[0] && listName(n.arguments[0]) : callee.type === 'MemberExpression' ? listName(callee.object) : callee.name
    }
    if (n.type === 'ArrayExpression' && n.elements[0]?.type === 'SpreadElement') return listName(n.elements[0].argument)
  }
  /** What the code itself calls an element. */
  function called(el: Node, list: string | undefined, ref: Node | null): string | undefined {
    if (list && !EMPTY_NAMES.has(list)) return words(single(list))
    if (ref?.type === 'Identifier' && !EMPTY_NAMES.has(ref.name)) return words(ref.name.replace(/(Ref|El)$/, ''))
    const label = content(attribute(el, 'aria-label'))
    const said = label?.type === 'Literal' ? String(label.value) : label?.type === 'TemplateLiteral' ? label.quasis[0].value.cooked.trim() : ''
    if (said && said.length <= 24) return said
    const kids = el.children.filter((c: Node) => (c.type !== 'JSXText' || c.value.trim()) && c.expression?.type !== 'JSXEmptyExpression')
    if (kids.length !== 1) return
    if (kids[0].type === 'JSXText') { const t = kids[0].value.trim().replace(/\s+/g, ' '); return t.length <= 24 ? t : undefined }
    if (kids[0].type === 'JSXExpressionContainer') return contentName(kids[0].expression)
  }
  function contentName(node: Node): string | undefined {
    const n = open(node)
    if (!n) return
    if (n.type === 'Identifier') return EMPTY_NAMES.has(n.name) ? undefined : words(n.name)
    if (n.type === 'MemberExpression' && !n.computed) return EMPTY_NAMES.has(n.property.name) ? undefined : words(n.property.name)
    if (n.type === 'LogicalExpression') return contentName(n.left)
    if (n.type === 'CallExpression' && n.arguments.length && open(n.callee)?.type === 'Identifier') return contentName(n.arguments[0])
  }

  // The classes: from the element to every text its className can come from
  const classes = new Map<number, RawClass>()
  const from = (node: Node | null | undefined, when: string[], see: (text: string, start: number, when: string[], ends: [boolean, boolean]) => void, seen: Set<Node>): void => {
    const n = open(node)
    if (!n || seen.has(n)) return
    const go = (next: Node | null | undefined, also?: string) => from(next, also ? [...when, also] : when, see, seen)
    const say = (test: Node) => { const t = code.slice(test.start, test.end).replace(/^Boolean\((.*)\)$/, '$1').replace(/^([^&|?]+) ===? ([^&|?]+)$/, '$1 is $2').replace(/^([^&|?]+) !==? ([^&|?]+)$/, "$1 isn't $2"); return t.length <= 28 ? t : `${t.slice(0, 26)}…` }
    const not = (t: string) => (t.startsWith('!') ? t.slice(1) : / is \S+$/.test(t) ? t.replace(/ is (\S+)$/, " isn't $1") : / isn't \S+$/.test(t) ? t.replace(/ isn't (\S+)$/, ' is $1') : /[ ?&|=]/.test(t) ? `not (${t})` : `not ${t}`)
    switch (n.type) {
      case 'Literal': if (typeof n.value === 'string') see(code.slice(n.start + 1, n.end - 1), n.start + 1, when, [true, true]); return
      case 'TemplateLiteral':
        n.quasis.forEach((q: Node, i: number) => see(q.value.raw, code.indexOf(q.value.raw, q.start - 1), when, [i === 0, i === n.quasis.length - 1]))
        n.expressions.forEach((e: Node) => go(e))
        return
      case 'ConditionalExpression': go(n.consequent, say(n.test)); go(n.alternate, not(say(n.test))); return
      case 'LogicalExpression': if (n.operator === '&&') go(n.right, say(n.left)); else { go(n.left); go(n.right) } return
      case 'BinaryExpression': if (n.operator === '+') { go(n.left); go(n.right) } return
      case 'ArrayExpression': n.elements.forEach((e: Node) => go(e)); return
      case 'ObjectExpression':
        for (const p of n.properties) if (p.type === 'Property') {
          const value = open(p.value)!
          if (/^(Literal|TemplateLiteral|ArrayExpression|ObjectExpression)$/.test(value.type) && typeof value.value !== 'boolean') go(value, /^(variants|base)$/.test(p.key.name ?? '') ? undefined : String(p.key.name ?? p.key.value))
          else if (p.key.type === 'Literal') from(p.key, [...when, say(value)], see, seen)
        }
        return
      case 'CallExpression': {
        const callee = open(n.callee)!
        if (callee.type === 'Identifier' && consts.has(callee.name)) go(callee)
        else if (callee.type === 'MemberExpression') go(callee.object)
        n.arguments.forEach((a: Node) => a.type !== 'SpreadElement' && go(a))
        return
      }
      case 'MemberExpression': return go(n.object)
      case 'Identifier': {
        const found = consts.get(n.name)
        if (found?.length !== 1) return
        seen.add(n)
        const what = found[0]!
        return what.type === 'VariableDeclarator' ? go(what.init) : go(what)
      }
      case 'ArrowFunctionExpression': case 'FunctionExpression': case 'FunctionDeclaration':
        if (seen.has(n)) return
        seen.add(n)
        if (n.body.type !== 'BlockStatement') return go(n.body)
        visit(n.body, (s) => { if (s !== n.body && isFunction(s)) return false; if (s.type === 'ReturnStatement') go(s.argument) })
    }
  }
  for (const el of jsx) {
    const tag = nameOf(el.openingElement.name)
    const raw = marked.get(el), own = isOwn(tag)
    if (!raw && !own) continue
    for (const a of el.openingElement.attributes) {
      if (a.type !== 'JSXAttribute' || !/^(className|\w+ClassName|class)$/.test(a.name.name) || (own && a.name.name !== 'className')) continue
      from(a.value?.type === 'JSXExpressionContainer' ? a.value.expression : a.value, [], (text, start, when, ends) => {
        if (raw && raw.classes === undefined && !when.length && ends[1]) raw.classes = start + text.length
        for (const m of text.matchAll(/\S+/g)) {
          // half a class, the other half comes from an expression
          if ((m.index === 0 && !ends[0]) || (m.index + m[0].length === text.length && !ends[1])) continue
          const parts = CLASS.exec(m[0])
          if (!parts) continue
          const at = start + m.index
          const known = classes.get(at) ?? { id: '', start: at, end: at + m[0].length, variant: parts[1] ?? '', utility: parts[2]!, end_: parts[3]!, when: when.join(', '), line: lineOf(at), on: [], uses: [] }
          if (raw) { if (!known.on.includes(raw.id)) known.on.push(raw.id) } else if (!known.uses.includes(tag)) known.uses.push(tag)
          classes.set(at, known)
        }
      }, new Set())
      if (raw) visit(a, (n) => { if (n.type === 'Identifier' && /^(className|class)$/.test(n.name)) raw.takes = true })
    }
  }

  // The numbers: constants, and what a movement is set to
  const found: RawNumber[] = []
  const markedAround = (node: Node) => { for (const at of up(node)) if (at.type === 'JSXElement') return marked.get(at)?.id ?? nameOf(at.openingElement.name) }
  /** Counts the elements that the code around a name works on: those whose ref it uses. */
  const workedOn = (node: Node, votes: Map<string, number>) => {
    const component = componentAt(node).node
    for (const at of up(node)) {
      if (!isFunction(at)) continue
      if (at === component) break
      let any = false
      visit(at, (n) => {
        if (n.type === 'MemberExpression' && n.property.name === 'current' && n.object.type === 'Identifier') for (const id of refs.get(n.object.name) ?? []) {
          any = true
          votes.set(id, (votes.get(id) ?? 0) + (elements[Number(id)]!.tag === 'canvas' ? 100 : 1)) // who draws does it with numbers
        }
      })
      if (any) return
    }
  }
  for (const literal of numbers) {
    const sign = literal.parent!.type === 'UnaryExpression' && literal.parent!.operator === '-' ? literal.parent! : literal
    const holder = sign.parent!
    let name = '', uses: Node[] = []
    if (holder.type === 'VariableDeclarator' && holder.init === sign && holder.parent!.kind === 'const' && holder.id.type === 'Identifier') {
      name = holder.id.name
      uses = names.filter((n) => n.name === name && n !== holder.id && !(n.parent!.type === 'MemberExpression' && n.parent!.property === n && !n.parent!.computed))
    } else if (holder.type === 'Property' && holder.value === sign && MOTION.test(holder.key.name ?? '')) name = holder.key.name, uses = [literal]
    else if (holder.type === 'JSXExpressionContainer' && holder.parent!.type === 'JSXAttribute' && MOTION.test(holder.parent!.name.name)) name = holder.parent!.name.name, uses = [literal]
    if (!name || !uses.length) continue
    // an object with movements may itself have a name
    for (const at of up(literal)) if (at.type === 'VariableDeclarator' && at.init?.type === 'ObjectExpression' && at.id.name) uses = names.filter((n) => n.name === at.id.name && n !== at.id)
    const on = new Set<string>(), through = new Set<string>()
    const votes = new Map<string, number>()
    for (const use of uses) {
      const around = markedAround(use)
      if (around && /^\d+$/.test(around)) on.add(around)
      else if (around && isOwn(around)) through.add(around)
      else workedOn(use, votes)
    }
    const most = [...votes].sort((a, b) => b[1] - a[1])[0]
    if (most && !on.size && !through.size) {
      // a constant at the top of a file with a drawing in it is about that drawing, not about the box around it
      const winner = elements[Number(most[0])]!, drawing = elements.find((e) => e.tag === 'canvas' && e.component === winner.component)
      on.add(drawing && winner.top && holder.parent?.parent?.type !== 'BlockStatement' ? drawing.id : winner.id)
    }
    if (!on.size && !through.size) {
      const component = uses.map((n) => componentAt(n).name).find(Boolean) ?? Object.keys(tops)[0]
      if (component === undefined) continue
      const drawing = elements.find((e) => e.tag === 'canvas' && e.component === component)
      if (drawing) on.add(drawing.id)
      else {
        tops[component]?.on.forEach((id) => on.add(id))
        tops[component]?.uses.forEach((u) => through.add(u))
      }
    }
    const line = lineOf(sign.start)
    const note = holder.type === 'VariableDeclarator' ? /\/\/\s*(.+)/.exec(lineText(line))?.[1]?.split(/[:.;,(]/)[0]?.trim() : undefined
    const about = `${name} ${note ?? ''}`
    const kind: Kind = /stiff|spring k|_K\b|^k\b/i.test(about) ? 'stiffness' : /damp|_C\b|^c\b/i.test(about) ? 'damping' : /duration|delay|\bms\b|millisec|stagger|time|morph|dissolve|fade/i.test(about) ? 'time' : /pitch|gap|step|spacing/i.test(about) ? 'pitch' : /dot|size|radius|width|height/i.test(about) ? 'dot' : 'number'
    const label = note ? note.charAt(0).toUpperCase() + note.slice(1) : name.length > 1 ? words(name) : kind === 'number' ? `“${name}”` : words(kind)
    found.push({ id: '', start: sign.start, end: sign.end, value: Number(code.slice(sign.start, sign.end)), kind, label, line, on: [...on], uses: [...through] })
  }

  // Ids that stay the same when only a value changes
  const ordered = [...classes.values()].sort((a, b) => a.start - b.start)
  ordered.forEach((c, i) => (c.id = `c${i}`))
  found.sort((a, b) => a.start - b.start).forEach((n, i) => (n.id = `n${i}`))
  return { elements, classes: ordered, numbers: found.filter((n) => Number.isFinite(n.value)), tops }
}
