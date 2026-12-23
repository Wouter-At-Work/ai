/**
 * Writes the first example of a component: what it gets is copied from where the repo already uses it, and whatever is
 * missing there is made up from its types. After that the example is an ordinary file that anyone can change.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import ts from 'typescript'
import type { Listed } from '../manifest'
import type { Project } from './project'
import { words } from './analyse'

type Copied = { props: Map<string, string>; imports: Map<string, string>; consts: string[]; score: number }

export function writeExample(project: Project, { slug, name, file }: Listed) {
  const at = project.preview(slug)
  if (existsSync(at)) return
  const full = join(project.repo, file), code = readFileSync(full, 'utf8')
  const isDefault = new RegExp(`export default (async )?(function|class)? ?${name}\\b`).test(code)
  const self = name
  const wanted = propsOf(full, name, isDefault, project)
  const used = usage(project, name, full)
  const props = new Map<string, string>()
  const known = new Set(wanted.map((p) => p.name))
  for (const { name, optional, guess } of wanted) {
    const copied = used?.props.get(name)
    if (copied !== undefined) props.set(name, copied)
    else if (!optional || (name === 'children' && takesChildren(code, self))) { if (guess !== undefined) props.set(name, guess) }
  }
  for (const [name, value] of used?.props ?? []) if (!known.has(name) && !wanted.length) props.set(name, value)

  // What it is set to, together with what sets it
  const states: string[] = [], before: string[] = []
  for (const { name: setter, isFunction } of wanted) {
    if (!isFunction) continue
    const from = setter === 'onChange' || setter === 'onSelect' || setter === 'onValueChange' ? ['value', 'checked', 'selected', 'active', 'current'] : [/^on([A-Z]\w*)Change$/.exec(setter)?.[1], /^set([A-Z]\w*)$/.exec(setter)?.[1]].flatMap((n) => (n ? [n.charAt(0).toLowerCase() + n.slice(1)] : []))
    const prop = from.find((n) => known.has(n))
    if (!prop) continue
    const list = wanted.find((p) => p.items?.includes(prop) && props.has(p.name))
    if (list) {
      before.push(`const ${list.name} = ${props.get(list.name)}`)
      props.set(list.name, list.name)
    }
    const type = wanted.find((p) => p.name === prop)!
    states.push(`const [${prop}, set${prop.charAt(0).toUpperCase()}${prop.slice(1)}] = useState<any>(${list ? `${list.name}[0]?.${prop}` : props.get(prop) ?? type.guess ?? 'undefined'})`)
    props.set(prop, prop)
    props.set(setter, `(to: any) => set${prop.charAt(0).toUpperCase()}${prop.slice(1)}(to)`)
  }

  // What it asks from a provider, when that is in this repo too
  const { own, packages } = providers(project, full)
  const around = own.filter((p) => p.name !== name).map((p) => {
    const given = propsOf(p.file, p.name, false, project).filter((x) => !x.optional && x.name !== 'children' && x.guess !== undefined)
    return { ...p, attributes: given.map((x) => ` ${x.name}={${x.guess}}`).join('') }
  })
  const common = PROVIDERS.filter((p) => packages.has(p.from))
  // the file that starts the translations, or there are no texts
  const texts = packages.has('react-i18next') ? project.find(/\.use\(\s*initReactI18next\s*\)/).find((f) => !/test|mock|stories/i.test(f)) : undefined
  const unknown = wanted.filter((p) => !p.optional && !props.has(p.name) && p.name !== 'children').map((p) => p.name)
  const all = [...props.values(), ...before, ...(used?.consts ?? [])].join('\n')
  const imports = [...(used?.imports ?? [])].filter(([local]) => new RegExp(`\\b${local}\\b`).test(all) && local !== name).map(([, line]) => line)
  const measures = /offset(Width|Height|Left|Top)|getBoundingClientRect|scrollWidth/.test(code) && /\.style\b|style=\{/.test(code)
  const children = props.get('children')
  props.delete('children')
  const attributes = [...props].map(([k, v]) => (v === 'true' ? k : /^"[^"\\{}]*"$/.test(v) ? `${k}=${v}` : `${k}={${v}}`))
  if (measures) attributes.unshift('key={version}')
  const start = `<${name}${attributes.length ? (attributes.join(' ').length > 90 ? `\n      ${attributes.join('\n      ')}\n    ` : ` ${attributes.join(' ')}`) : ''}`
  const inside = children === undefined ? undefined : /^"[^"\\{}<>]*"$/.test(children) ? children.slice(1, -1) : /^</.test(children) ? children : `{${children}}`
  const element = inside === undefined ? `${start}${start.endsWith(' ') ? '' : ' '}/>` : `${start}>${inside}</${name}>`
  const wrap = (code: string) => [...around, ...common].reduce((inside, p) => `<${p.name}${p.attributes}>\n      ${inside.replaceAll('\n', '\n  ')}\n    </${p.name}>`, code)
  const text = `${states.length ? `import { useState } from 'react'\n` : ''}import ${isDefault ? name : `{ ${name} }`} from '@repo/${file.replace(/\.\w+$/, '')}'
${around.map((p) => `import { ${p.name} } from '@repo/${relative(project.repo, p.file).replace(/\.\w+$/, '')}'\n`).join('')}${imports.length ? `${[...new Set(imports)].join('\n')}\n` : ''}${common.map((p) => `import { ${p.imports} } from '${p.from}'\n`).join('')}${texts ? `import '@repo/${texts.replace(/\.\w+$/, '')}'\n` : ''}${common.some((p) => p.first) ? `\n${common.flatMap((p) => p.first ?? []).join('\n')}\n` : ''}${used?.consts.length ? `\n${used.consts.join('\n')}\n` : ''}
/** How ${name} looks on the canvas. Change this to show it with other content; the component itself stays as it is.${unknown.length ? ` It also asks for: ${unknown.join(', ')}.` : ''} */
export default function Preview(${measures ? '{ version }: { version: number }' : ''}) {
${[...before, ...states].map((l) => `  ${l}\n`).join('')}  return (
    ${wrap(wide(code, name) ? `<div style={{ width: 640 }}>\n      ${element.replaceAll('\n', '\n  ')}\n    </div>` : element)}
  )
}
`
  mkdirSync(dirname(at), { recursive: true })
  writeFileSync(at, text)
}

/** What many apps have around everything. */
const PROVIDERS: { from: string; imports: string; name: string; attributes: string; first?: string }[] = [
  { from: '@tanstack/react-query', imports: 'QueryClient, QueryClientProvider', name: 'QueryClientProvider', attributes: ' client={queries}', first: 'const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } })' },
  { from: '@tanstack/react-router', imports: 'createMemoryHistory, createRootRoute, createRouter, RouterContextProvider', name: 'RouterContextProvider', attributes: ' router={router as any}', first: 'const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() })' },
  { from: 'react-router-dom', imports: 'MemoryRouter', name: 'MemoryRouter', attributes: '' },
  { from: 'react-router', imports: 'MemoryRouter', name: 'MemoryRouter', attributes: '' },
]

/** Whether what is put inside a component shows up: it says so, or it passes everything on to an element that can hold something. */
function takesChildren(code: string, name: string) {
  if (/\bchildren\b/.test(code)) return true
  const body = code.slice(Math.max(0, code.search(new RegExp(`(function|const) ${name}\\b`))))
  const first = /return\s*\(?\s*<(\w[\w.]*)([^<]*)/.exec(body)
  return Boolean(first && /\{\.\.\.\w+\}/.test(first[2]!) && !/^(input|img|textarea|hr|br|svg|path|video|audio|iframe|canvas|select)$|Input|Separator/.test(first[1]!))
}

/** The providers of the hooks that a component and what is in it use: `useMusic` comes from the same file as `MusicProvider`. */
function providers(project: Project, full: string) {
  const found = new Map<string, { name: string; file: string }>(), packages = new Set<string>(), seen = new Set<string>()
  const locate = (said: string, from: string) => {
    const short = project.paths.find((p) => said.startsWith(p.start) && p.start)
    const base = said.startsWith('.') ? resolve(dirname(from), said) : short ? short.to[0]!.replace('*', said.slice(short.start.length)) : ''
    return base && ['', '.tsx', '.ts', '.jsx', '/index.tsx', '/index.ts'].map((e) => base + e).find((f) => /\.[jt]sx?$/.test(f) && existsSync(f))
  }
  const walk = (file: string, depth: number, wanted = '') => {
    if (seen.has(file) || depth > 4) return
    seen.add(file)
    const code = readFileSync(file, 'utf8')
    // a file that only passes others on: just the ones that were asked for
    const asked = wanted.match(/\w+/g)?.filter((n) => !/^(type|as)$/.test(n)) ?? []
    for (const [, names, said] of code.matchAll(/^export (?!type)(\*|\{[^}]*\}) from ['"]([^'"]+)['"]/gm)) {
      const next = locate(said!, file)
      if (next && asked.some((n) => new RegExp(names === '*' ? `^export [^\\n]*\\b${n}\\b` : `\\b${n}\\b`, 'm').test(names === '*' ? readFileSync(next, 'utf8') : names!))) walk(next, depth, wanted)
    }
    for (const [, names, said] of code.matchAll(/^import (?!type)([^'"]*?) from ['"]([^'"]+)['"]/gm)) {
      const next = locate(said!, file)
      if (!next) { if (/\buse[A-Z]|\b(create|Nav)?Link\b/.test(names!)) packages.add(said!); continue }
      const provider = /\buse[A-Z]/.test(names!) && offers(readFileSync(next, 'utf8'))
      if (provider) found.set(provider, { name: provider, file: next })
      walk(next, depth + 1, names)
    }
  }
  const code = readFileSync(full, 'utf8'), here = offers(code)
  // the hook and the provider can also be in the file itself, next to all parts that use them
  if (here && new RegExp(`\\buse${here.replace(/Provider$/, '')}\\(`).test(code)) found.set(here, { name: here, file: full })
  walk(full, 0)
  // react-router-dom is react-router with more around it
  if (packages.has('react-router-dom')) packages.delete('react-router')
  return { own: [...found.values()], packages }
}

const offers = (code: string) => /export (?:function|const) ([A-Z]\w*Provider)\b/.exec(code)?.[1] ?? /^export \{[^}]*?\b([A-Z]\w*Provider)\b/m.exec(code)?.[1]

/** Whether a component takes the width it gets, instead of having one of its own. */
function wide(code: string, name: string) {
  const from = code.search(new RegExp(`(function|const) ${name}\\b`))
  const first = /return\s*\(?\s*<(\w[\w.]*)([^>]*)/.exec(code.slice(Math.max(0, from)))
  if (!first) return false
  const [, tag = '', rest = ''] = first
  if (/^(button|a|span|label|input|svg|img|Link|canvas|kbd|code|select)$/.test(tag)) return false
  return !/\binline|\bw-(fit|max|\[|\d)|\bsize-|\bfixed\b/.test(rest)
}

type Prop = { name: string; optional: boolean; guess?: string; isFunction: boolean; /** What the things in a list have. */ items?: string[] }

function propsOf(full: string, name: string, isDefault: boolean, project: Project): Prop[] {
  const paths = Object.fromEntries(project.paths.map((p) => [`${p.start}${p.end || p.to[0]?.includes('*') ? '*' : ''}${p.end}`, p.to]))
  const options: ts.CompilerOptions = {
    strict: true, noEmit: true, skipLibCheck: true, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowJs: true, resolveJsonModule: true, esModuleInterop: true, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], paths, types: [],
  }
  // Packages are large and say little about the props. React's own types are enough.
  const host = ts.createCompilerHost(options), cache = ts.createModuleResolutionCache(project.repo, (f) => f, options)
  host.resolveModuleNameLiterals = (names, from, redirected) => names.map(({ text }) => {
    const { resolvedModule } = ts.resolveModuleName(text, from, options, host, cache, redirected)
    return { resolvedModule: resolvedModule && resolvedModule.isExternalLibraryImport && !/\/(@types\/react|react|csstype)\//.test(resolvedModule.resolvedFileName) ? undefined : resolvedModule }
  })
  const program = ts.createProgram([full], options, host)
  const checker = program.getTypeChecker(), source = program.getSourceFile(full)!
  const module = checker.getSymbolAtLocation(source)
  const symbol = module && checker.getExportsOfModule(module).find((s) => s.name === (isDefault ? 'default' : name))
  const type = symbol && checker.getTypeOfSymbolAtLocation(symbol, source)
  const given = type?.getCallSignatures()[0]?.parameters[0]
  if (!given) return []
  const props = checker.getTypeOfSymbolAtLocation(given, source)

  const guess = (type: ts.Type, name: string, nth: number, depth: number): string | undefined => {
    if (depth > 5 || type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown | ts.TypeFlags.Undefined | ts.TypeFlags.Void | ts.TypeFlags.Never)) return undefined
    const n = nth ? ` ${nth}` : ''
    if (type.flags & ts.TypeFlags.TypeParameter) {
      const limit = checker.getBaseConstraintOfType(type)
      return limit && !(limit.flags & ts.TypeFlags.Unknown) ? guess(limit, name, nth, depth + 1) : JSON.stringify(`${name}${nth ? `-${nth}` : ''}`)
    }
    const called = type.aliasSymbol?.name ?? type.symbol?.name
    if (called === 'ReactNode' || called === 'ReactElement' || called === 'Element' && /react/i.test(type.symbol?.declarations?.[0]?.getSourceFile().fileName ?? '')) return JSON.stringify(`${words(name === 'children' ? 'Text' : name)}${n}`)
    if (type.isUnion()) {
      if (type.types.some((t) => t.symbol?.name === 'ReactElement')) return JSON.stringify(`${words(name === 'children' ? 'Text' : name)}${n}`)
      const some = type.types.filter((t) => !(t.flags & (ts.TypeFlags.Undefined | ts.TypeFlags.Null)))
      const literals = some.filter((t) => t.isLiteral())
      if (literals.length) return guess(literals[Math.max(0, nth - 1) % literals.length]!, name, nth, depth)
      if (some.every((t) => t.flags & ts.TypeFlags.BooleanLiteral)) return 'false'
      return some[0] && guess(some[0], name, nth, depth + 1)
    }
    if (type.isStringLiteral()) return JSON.stringify(type.value)
    if (type.isNumberLiteral()) return String(type.value)
    if (type.flags & ts.TypeFlags.BooleanLike) return 'false'
    if (type.flags & ts.TypeFlags.StringLike) {
      if (/url|embed/i.test(name)) return '"about:blank"'
      if (/href|link/i.test(name)) return '"#"'
      if (/src|image|poster|cover|avatar/i.test(name)) return `"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='640' height='400'%3E%3Crect width='100%25' height='100%25' fill='%23bbb'/%3E%3C/svg%3E"`
      if (/colou?r|fill|accent/i.test(name)) return '"#4a90e2"'
      if (/date|time|At$/.test(name)) return '"2026-01-15"'
      return JSON.stringify(/^(id|slug|key|value)$/i.test(name) ? `${name}${nth ? `-${nth}` : ''}` : `${words(name)}${n}`)
    }
    if (type.flags & ts.TypeFlags.NumberLike) return /count|total|length|max|amount/i.test(name) ? '5' : /index|step|page|id$|^n$/i.test(name) ? String(nth || 1) : /progress|ratio|opacity|percent|^t$/i.test(name) ? '0.5' : /width/i.test(name) ? '320' : /height|size/i.test(name) ? '200' : /duration/i.test(name) ? '12' : '1'
    if (checker.isTupleType(type)) return `[${checker.getTypeArguments(type as ts.TypeReference).map((t, i) => guess(t, name, i + 1, depth + 1) ?? 'undefined').join(', ')}]`
    if (checker.isArrayType(type) || called === 'ReadonlyArray') {
      const of = checker.getTypeArguments(type as ts.TypeReference)[0]!
      const one = name.replace(/ies$/, 'y').replace(/s$/, '')
      const items = [1, 2, 3].map((i) => guess(of, one, i, depth + 1))
      return items[0] === undefined ? '[]' : `[${items.join(', ')}]`
    }
    const signature = type.getCallSignatures()[0]
    if (signature) {
      const back = guess(signature.getReturnType(), name, 0, depth + 1)
      return `() => ${back === undefined ? '{}' : back.startsWith('{') ? `(${back})` : back}`
    }
    if (called === 'RefObject' || called === 'MutableRefObject') return '{ current: null }'
    if (called === 'Date') return 'new Date()'
    if (called === 'Map' || called === 'Set') return `new ${called}()`
    if (/^HTML|^SVG|^(Element|Node|Window|Document|AbortSignal|Event)$/.test(called ?? '')) return 'null as any'
    if (type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) {
      const fields = checker.getPropertiesOfType(type).flatMap((p) => {
        const optional = Boolean(p.flags & ts.SymbolFlags.Optional)
        if (optional && !/^(label|title|name|description|text)$/.test(p.name)) return []
        const value = guess(checker.getTypeOfSymbolAtLocation(p, source), p.name, nth, depth + 1)
        return value === undefined ? [] : [`${/^[\w$]+$/.test(p.name) ? p.name : JSON.stringify(p.name)}: ${value}`]
      })
      return fields.length ? `{ ${fields.join(', ')} }` : '{}'
    }
    return undefined
  }
  return checker.getPropertiesOfType(props)
    // `ComponentProps<'button'>` has hundreds: only its content matters
    .filter((p) => p.name === 'children' || !p.declarations?.every((d) => /node_modules/.test(d.getSourceFile().fileName)))
    .map((p) => {
      const type = checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(p, source))
      const of = checker.isArrayType(type) || type.symbol?.name === 'ReadonlyArray' ? checker.getTypeArguments(type as ts.TypeReference)[0] : undefined
      return {
        name: p.name, optional: Boolean(p.flags & ts.SymbolFlags.Optional), isFunction: type.getCallSignatures().length > 0, guess: guess(type, p.name, 0, 0),
        items: of && of.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection) ? checker.getPropertiesOfType(of).map((f) => f.name) : undefined,
      }
    })
}

/** The place in the repo that says the most about how a component is used, as far as that works outside of that place. */
function usage(project: Project, name: string, own: string): Copied | undefined {
  let best: Copied | undefined
  const sources = existsSync(join(project.repo, 'src')) ? 'src' : '.'
  for (const path of new Bun.Glob(`${sources}/**/*.{tsx,jsx}`).scanSync({ cwd: project.repo })) {
    if (path.includes('node_modules')) continue
    const full = join(project.repo, path), code = readFileSync(full, 'utf8')
    if (!new RegExp(`<${name}[\\s/>]`).test(code)) continue
    if (full !== own && !new RegExp(`import[^;]*\\b${name}\\b`).test(code)) continue
    const file = ts.createSourceFile(full, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const imports = new Map<string, string>(), consts = new Map<string, ts.VariableDeclaration>()
    for (const s of file.statements) {
      if (ts.isImportDeclaration(s) && s.importClause && !s.importClause.isTypeOnly) {
        const said = (s.moduleSpecifier as ts.StringLiteral).text
        const from = said.startsWith('.') ? `@repo/${relative(project.repo, resolve(dirname(full), said))}` : said
        const { name: all, namedBindings: some } = s.importClause
        if (all) imports.set(all.text, `import ${all.text} from '${from}'`)
        if (some && ts.isNamespaceImport(some)) imports.set(some.name.text, `import * as ${some.name.text} from '${from}'`)
        if (some && ts.isNamedImports(some)) for (const e of some.elements) if (!e.isTypeOnly) imports.set(e.name.text, `import { ${e.propertyName ? `${e.propertyName.text} as ` : ''}${e.name.text} } from '${from}'`)
      }
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) consts.set(d.name.text, d)
    }
    /** What a piece of code needs from around it. Null when that only exists there. */
    const needs = (node: ts.Node): { imports: Set<string>; consts: Set<string> } | null => {
      const bound = new Set<string>(), out = { imports: new Set<string>(), consts: new Set<string>() }
      let fine = true
      const bind = (n: ts.BindingName): void => { if (ts.isIdentifier(n)) bound.add(n.text); else n.elements.forEach((e) => { if (!ts.isOmittedExpression(e)) bind(e.name) }) }
      const collect = (n: ts.Node): void => { if (ts.isParameter(n) || ts.isVariableDeclaration(n)) bind(n.name); ts.forEachChild(n, collect) }
      collect(node)
      const look = (n: ts.Node): void => {
        if (ts.isTypeNode(n)) return
        if (ts.isIdentifier(n)) {
          const p = n.parent
          if ((ts.isPropertyAccessExpression(p) && p.name === n) || (ts.isPropertyAssignment(p) && p.name === n) || ts.isJsxAttribute(p) || bound.has(n.text)) return
          if (/^[a-z]/.test(n.text) && (ts.isJsxOpeningLikeElement(p) || ts.isJsxClosingElement(p))) return
          if (imports.has(n.text)) return void out.imports.add(n.text)
          const own = consts.get(n.text)
          if (own?.initializer) {
            if (out.consts.has(n.text)) return
            const more = needs(own.initializer)
            if (!more || own.initializer.getText().length > 1500) return void (fine = false)
            more.imports.forEach((i) => out.imports.add(i))
            more.consts.forEach((c) => out.consts.add(c))
            return void out.consts.add(n.text)
          }
          if (!/^(undefined|NaN|Infinity|Math|Object|Array|String|Number|Boolean|JSON|Date|Intl|console)$/.test(n.text)) fine = false
          return
        }
        if (n.kind === ts.SyntaxKind.ThisKeyword || ts.isAwaitExpression(n)) fine = false
        if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^use[A-Z]/.test(n.expression.text)) fine = false
        ts.forEachChild(n, look)
      }
      look(node)
      return fine ? out : null
    }
    const see = (node: ts.Node): void => {
      if (ts.isJsxOpeningLikeElement(node) && node.tagName.getText() === name) {
        const found: Copied = { props: new Map(), imports: new Map(), consts: [], score: full === own ? -1 : 0 }
        const take = (prop: string, value: ts.Node, text: string) => {
          const need = needs(value)
          if (!need) return
          for (const i of need.imports) found.imports.set(i, imports.get(i)!)
          for (const c of need.consts) { const line = `const ${consts.get(c)!.getText()}`; if (!found.consts.includes(line)) found.consts.push(line) }
          found.props.set(prop, text)
          found.score += prop === 'className' ? 0 : 1
        }
        for (const a of node.attributes.properties) {
          if (!ts.isJsxAttribute(a) || a.name.getText() === 'key' || a.name.getText() === 'ref') continue
          const { initializer: i } = a, prop = a.name.getText()
          if (!i) take(prop, a, 'true')
          else if (ts.isStringLiteral(i)) take(prop, i, JSON.stringify(i.text))
          else if (ts.isJsxExpression(i) && i.expression) take(prop, i.expression, i.expression.getText())
        }
        if (ts.isJsxOpeningElement(node)) {
          const kids = node.parent.children.filter((c) => !(ts.isJsxText(c) && !c.text.trim()))
          const all = node.parent.children
          if (kids.length) {
            const text = code.slice(all[0]!.pos, all.at(-1)!.end).trim()
            const only = kids.length === 1 ? kids[0]! : null
            take('children', node.parent, only && ts.isJsxText(only) && !/[{}<>&"]/.test(text) ? JSON.stringify(text.replace(/\s+/g, ' ')) : only && !ts.isJsxText(only) && !ts.isJsxExpression(only) ? text : `<>${text}</>`)
          }
        }
        if (!best || found.score > best.score) best = found
      }
      ts.forEachChild(node, see)
    }
    see(file)
  }
  return best
}
