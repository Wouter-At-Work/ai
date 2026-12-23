import type { IncomingMessage, ServerResponse } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { parseAst, type ModuleNode, type Plugin, type ViteDevServer } from 'vite'
import { groupOf, HEX, type Disk, type Setting, type Spot, type Value, type Values } from '../manifest'
import { writeExample } from './example'
import { HOME, PREVIEWS } from './places'
import type { Project } from './project'
import type { Agent } from './agent'
import type { History } from './history'
import { Source } from './source'
import { readTokens } from './tokens'

const clean = (id: string) => id.split('?')[0]!
/** Parts of Next that need its server around them. */
const STUBS: Record<string, string> = {
  'next/link': 'next-link.tsx', 'next/image': 'next-image.tsx', 'next/navigation': 'next-navigation.ts', 'next/dynamic': 'next-dynamic.tsx', 'next/headers': 'nothing.ts', 'next/cache': 'nothing.ts',
  'server-only': 'nothing.ts', 'client-only': 'nothing.ts',
}

/** What a version with these values is called. */
function titled(next: Values, was: Disk) {
  const [first, ...more] = Object.keys(next)
  const same = first && more.every((id) => was.defs[id]!.label === was.defs[first]!.label && next[id] === next[first])
  if (!first || !same) return `${1 + more.length} values changed`
  const say = (v: Setting) => (v === '' ? 'none' : String(v))
  return `${was.defs[first]!.label} ${say(next[first]!)}${more.length ? ` in ${1 + more.length} places` : `, was ${say(was.values[first]!)}`}`
}

/**
 * Between the code and the canvas. The browser gets the code of the repo with marks on its elements, and with the numbers
 * that are being tried. On the disk nothing changes until Save.
 */
export function breakdown(project: Project, origins: string[], history: History | null, hire: (tell: (slug: string, version?: true) => void) => Agent | null): Plugin {
  const { repo } = project
  const source = new Source(repo)
  // Numbers not saved yet, for every component that is open. A style can't stand in for those.
  const drafts = new Map<string, { values: Values; defs: Record<string, Value> }>()
  const inRepo = (id: string) => id.startsWith(`${repo}/`) && !id.includes('/node_modules/')
  /** A file that is only there in the version on the canvas. */
  const added = (full: string) => ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'].map((e) => full + e).find((f) => source.shown?.files.has(relative(repo, f)) && !existsSync(f) && existsSync(source.place(relative(repo, f)))) ?? null
  const address = (slug: string) => `/@fs${project.preview(slug)}`

  /** The files of the repo that a component is made of. */
  const filesOf = async (server: ViteDevServer, slug: string) => {
    const first = await server.moduleGraph.getModuleByUrl(address(slug))
    const seen = new Set<ModuleNode>(), files = new Set<string>()
    const walk = (mod: ModuleNode | undefined) => {
      if (!mod || seen.has(mod)) return
      seen.add(mod)
      if (mod.file && inRepo(mod.file) && /\.[jt]sx$/.test(mod.file) && existsSync(source.place(relative(repo, mod.file)))) files.add(relative(repo, mod.file))
      mod.importedModules.forEach(walk)
    }
    walk(first)
    return [...files].sort()
  }
  const read = async (server: ViteDevServer, slug: string): Promise<Disk> => {
    if (history?.sync(slug) && source.shown?.slug === slug) await activate(server, slug)
    const [tokens, files] = await Promise.all([readTokens(project.css, project.styles), filesOf(server, slug)])
    return { ...source.read(files, tokens), tokens, work: history?.work(slug, agent !== null) ?? { notes: [], versions: [], shown: 0, kept: 0, agent: false } }
  }
  let agent: Agent | null = null
  const reload = async (server: ViteDevServer, files: Iterable<string>) => {
    for (const file of new Set(files)) for (const mod of server.moduleGraph.getModulesByFile(join(repo, file)) ?? []) await server.reloadModule(mod)
  }
  /** Puts the chosen version of a component on the canvas. Only what became different is loaded again. */
  const activate = async (server: ViteDevServer, slug: string) => {
    if (!history) return
    const text = (file: string) => { const at = source.place(file); return existsSync(at) ? String(Bun.hash(readFileSync(at))) : '' }
    const next = history.show(slug)
    // the folder of this version may just have been filled again: then what was loaded before is what counts
    const all = new Set([...(source.shown?.files ?? []), ...next.files])
    const before = new Map([...all].map((f) => [f, loaded.get(f) ?? '']))
    source.shown = next.files.size ? next : null
    const other = [...all].filter((f) => before.get(f) !== text(f))
    if (project.style(source.shown) || other.length) {
      // the styles first, or a new class would show for a moment without its look
      const { before, after } = project.styles
      for (const mod of [project.css, ...before, ...after].flatMap((f) => [...(server.moduleGraph.getModulesByFile(f) ?? [])])) {
        await server.reloadModule(mod)
        await server.transformRequest(mod.url).catch(() => {})
      }
    }
    await reload(server, other)
  }
  let back: { kept: number; shown: number } | null = null // where the last save came from
  const loaded = new Map<string, string>() // what the browser got last of every file
  const checked = (input: unknown, { values: now, defs, tokens }: Pick<Disk, 'values' | 'defs' | 'tokens'>): Values => {
    const values: Values = {}
    for (const [id, to] of Object.entries((input ?? {}) as Record<string, unknown>)) {
      const def = defs[id]
      if (def && to === now[id]) continue
      const group = def && groupOf(def.kind)
      const ok = typeof to === 'number'
        ? def && group !== 'color' && group !== 'shadow' && Number.isFinite(to) && to >= def.min && to <= def.max
        : typeof to === 'string' && group && (tokens[group].some((t) => t.name === to) || (group === 'color' && HEX.test(to)) || (to === '' && def.optional))
      if (!ok) throw new Error(`Not a usable value for ${def?.label ?? id}: ${to}`)
      values[id] = to as number | string
    }
    return values
  }
  const listed = (slug: string) => {
    const found = project.components().find((c) => c.slug === slug)
    if (!found && !existsSync(project.preview(slug))) throw Object.assign(new Error(`There is no component called ${slug} in ${repo}`), { status: 404 })
    return found
  }

  async function handle(server: ViteDevServer, request: IncomingMessage) {
    const { pathname, searchParams } = new URL(request.url ?? '/', 'http://x')
    const slug = searchParams.get('c') ?? ''
    if (request.method === 'GET') {
      if (pathname === '/list') return project.components()
      if (pathname === '/thumb') {
        const at = history && join(history.dir, 'rows', `${slug.replace(/[^\w-]/g, '')}-${Number(searchParams.get('n'))}.thumb`)
        if (!at || !existsSync(at)) return null
        return JSON.parse(readFileSync(at, 'utf8'))
      }
      const component = listed(slug)
      if (pathname === '/state') return read(server, slug)
      if (pathname === '/open') {
        if (component) writeExample(project, component)
        await activate(server, slug)
        return { name: component?.name ?? slug, preview: address(slug), file: project.preview(slug) }
      }
      throw Object.assign(new Error('Unknown request'), { status: 404 })
    }
    if (!origins.includes(request.headers.origin ?? '')) throw Object.assign(new Error('Wrong origin'), { status: 403 })
    listed(slug)
    let body = ''
    for await (const part of request) body += part
    const { values, stamps, ...more } = JSON.parse(body) as { values?: unknown; stamps?: Disk['stamps']; n?: number; id?: string; text?: string; spot?: Spot | null; about?: string }
    const filesIn = (slug: string) => { const d = drafts.get(slug); return Object.keys(d?.values ?? {}).map((id) => d!.defs[id]!.file) }
    const row = history?.row(slug)
    const again = async (files?: string[]) => {
      await activate(server, slug)
      return { ...(await read(server, slug)), ...(files && { files }) }
    }
    if (pathname === '/undo') {
      drafts.delete(slug)
      const files = source.undo()
      if (row && back) history!.settle(slug, back.kept, back.shown)
      return again(files)
    }
    if (row && pathname === '/show') {
      row.shown = history!.version(row, more.n ?? 0).n
      history!.store(slug)
      return again()
    }
    if (row && pathname === '/thumb') {
      if (!history!.row(slug).versions.some((v) => v.n === more.n) || (more.text?.length ?? 0) > 2_000_000) throw new Error('No such version')
      writeFileSync(join(history!.dir, 'rows', `${slug}-${more.n}.thumb`), JSON.stringify(JSON.parse(more.text!)))
      return { ok: true }
    }
    if (row && pathname === '/drop') {
      agent?.stop(slug, more.id!)
      row.notes = row.notes.filter((n) => n.id !== more.id)
      history!.store(slug)
      return read(server, slug)
    }
    const now = await read(server, slug)
    const next = checked(values, now)
    if (pathname === '/draft') {
      const before = filesIn(slug)
      if (Object.keys(next).length) drafts.set(slug, { values: next, defs: now.defs })
      else drafts.delete(slug)
      await reload(server, [...before, ...filesIn(slug)])
      return { ok: true }
    }
    const other = Object.keys(next).map((id) => now.defs[id]!.file).find((file) => stamps?.[file] !== now.stamps[file])
    if (other) throw Object.assign(new Error(`${other} was changed in the meantime. Try again.`), { status: 409 })
    if (row && pathname === '/note') {
      const text = more.text?.trim(), old = row.notes.find((n) => n.id === more.id)
      if (!text) throw new Error('There is nothing in this comment')
      if (old?.state === 'working') throw new Error('The agent is still busy with this one')
      // the agent goes on from what is on the canvas, with everything that is being tried
      history!.freeze(slug, source.change(next, now), titled(next, now))
      drafts.delete(slug)
      if (old) {
        if (text !== old.said.at(-1)?.text) old.said.push({ by: 'you', text })
        old.state = 'waiting'
        delete old.doing
      } else row.notes.push({ id: crypto.randomUUID().slice(0, 8), at: Date.now(), spot: more.spot ?? null, said: [{ by: 'you', text }], state: 'waiting', versions: [], about: more.about?.slice(0, 3000) })
      history!.store(slug)
      const answer = await again()
      if (agent) setTimeout(() => void agent!.next(slug), 50)
      return answer
    }
    if (row && pathname === '/save') {
      const was = { kept: row.kept, shown: row.kept }
      const last = history!.freeze(slug, source.change(next, now), titled(next, now))
      const files = source.write(history!.toWrite(slug))
      history!.settle(slug, last.n)
      back = was
      drafts.delete(slug)
      return again(files)
    }
    throw Object.assign(new Error('Unknown request'), { status: 404 })
  }

  /** The canvas, built for speed. Made again for every load of the page, which takes a few hundredths of a second. */
  const build = async () => {
    const result = await Bun.build({ entrypoints: [join(HOME, 'src/app/main.tsx')], target: 'browser', minify: { syntax: true }, define: { 'process.env.NODE_ENV': '"production"' }, jsx: { runtime: 'automatic', development: false } })
    return result.outputs[0]!.text()
  }

  return {
    name: 'breakdown',
    enforce: 'pre',
    async resolveId(id, importer) {
      if (id === 'virtual:project.css') return project.css
      if (id === 'virtual:styles') return project.sheets
      if (id === 'virtual:fonts.css') return project.fonts
      if (id.startsWith('@repo/')) return this.resolve(join(repo, id.slice(6)), importer, { skipSelf: true })
      if (!importer || !(inRepo(clean(importer)) || clean(importer).startsWith(`${PREVIEWS}/`))) return null
      if (STUBS[id]) return join(HOME, 'stubs', STUBS[id])
      for (const { start, end, to } of project.paths) {
        if (end || to[0]?.includes('*') ? !(id.startsWith(start) && id.endsWith(end)) : id !== start) continue
        for (const place of to) {
          const full = place.replace('*', id.slice(start.length, id.length - end.length))
          const found = (await this.resolve(full, importer, { skipSelf: true })) ?? added(full)
          if (found) return found
        }
      }
      if (id.startsWith('.')) return added(join(dirname(clean(importer)), id))
      // an example is outside of the repo, but uses its packages
      return !inRepo(clean(importer)) && /^[@a-z]/i.test(id) && !/^react(-dom)?(\/|$)/.test(id) ? this.resolve(id, join(repo, 'package.json'), { skipSelf: true }) : null
    },
    load(id) {
      const path = clean(id)
      if (path.endsWith('.svg') && /[?&]react\b/.test(id) && existsSync(path)) return drawing(readFileSync(path, 'utf8'))
      if (path === id && inRepo(path) && source.shown?.files.has(relative(repo, path)) && existsSync(source.place(relative(repo, path)))) return readFileSync(source.place(relative(repo, path)), 'utf8')
    },
    transform(code, id) {
      const path = clean(id)
      if (!inRepo(path) || id !== path) return null
      loaded.set(relative(repo, path), String(Bun.hash(code)))
      if (isAction(code)) return { code: actions(code), map: null }
      if (!/\.[jt]sx?$/.test(path)) return null
      code = code.replace(/import\.meta\.glob(?:<[^(]*>)?\(\s*(\[[^\]]*\]|['"][^'"]*['"])/g, (all) => all.replace(/(['"]!?)([^'".*!][^'"*]*)/g, (whole, start: string, said: string) => {
        const short = project.paths.find((p) => p.start && said.startsWith(p.start) && p.to[0]?.includes('*'))
        const to = short && relative(dirname(path), short.to[0]!.replace('*', said.slice(short.start.length)))
        return to === undefined ? whole : `${start}${to.startsWith('.') ? '' : './'}${to}${said.endsWith('/') ? '/' : ''}`
      }))
      if (!/x$/.test(path)) return SERVER.test(code) ? { code: withoutServer(code), map: null } : null
      const file = relative(repo, path)
      let text = code
      for (const { values, defs } of drafts.values()) text = source.apply(file, text, values, defs)
      text = source.mark(file, text)
      return { code: SERVER.test(text) ? withoutServer(text) : text, map: null }
    },
    configureServer(server) {
      agent = hire((slug, version) => {
        const tell = () => server.ws.send({ type: 'custom', event: 'breakdown:work', data: { slug, work: history!.work(slug, true) } })
        if (version && source.shown !== undefined && (source.shown?.slug ?? slug) === slug) void activate(server, slug).then(tell, tell)
        else tell()
      })
      server.middlewares.use('/__breakdown', (request: IncomingMessage, response: ServerResponse) => {
        const kind = /^\/app\.(js|css)$/.exec(request.url ?? '')?.[1]
        if (kind) {
          const text = kind === 'js' ? build() : Bun.file(join(HOME, 'src/app/app.css')).text()
          text.then((text) => {
            response.setHeader('content-type', kind === 'js' ? 'text/javascript' : 'text/css')
            response.setHeader('cache-control', 'no-store')
            response.end(text)
          }, (error) => { console.error(error); response.statusCode = 500; response.end(String(error)) })
          return
        }
        const answer = (status: number, body: unknown) => {
          response.statusCode = status
          response.setHeader('content-type', 'application/json')
          response.end(JSON.stringify(body))
        }
        handle(server, request).then((body) => answer(200, body), (error) => { if (!error.status) console.error(error); answer(error.status ?? 400, { error: error.message }) })
      })
    },
  }
}

/** Packages that only work on a server. What is imported from them becomes something that can be called and does nothing. */
const SERVER = /(?:from\s*|import\(\s*)['"](?:node:[\w/]+|fs|fs\/promises|path|crypto|os|child_process|stream|sharp|pg|payload[\w/-]*|@payloadcms\/[\w/-]+|@payload-config|mongoose|@prisma\/client|drizzle-orm[\w/-]*|@aws-sdk\/[\w-]+|ioredis|resend|nodemailer|next\/font\/\w+)['"]/
const withoutServer = (code: string) => {
  let any = false
  const lazy = code.replace(new RegExp(`${SERVER.source}\\s*\\)`, 'g'), () => { any = true; return 'Promise.resolve(__nothing)' })
  const text = lazy.replace(new RegExp(`^import\\s+(?!type\\b)([^'"]*?)\\s*${SERVER.source};?`, 'gm'), (all: string, names: string) => {
    any = true
    const consts: string[] = []
    const some = /\{([\s\S]*)\}/.exec(names)?.[1] ?? ''
    for (const n of some.split(',').map((x) => x.trim()).filter((x) => x && !/^type\s/.test(x))) consts.push(n.split(/\s+as\s+/).pop()!)
    const main = names.replace(/\{[\s\S]*\}/, '').replace(/\*\s+as\s+/, '').replace(/,/g, ' ').trim()
    if (main) consts.push(main)
    return consts.length ? `const ${consts.map((c) => `${c} = __nothing`).join(', ')};${'\n'.repeat(all.split('\n').length - 1)}` : ''
  })
  return any ? `${text}\nimport { nothing as __nothing } from '${join(HOME, 'stubs/nothing.ts')}'` : text
}

/** `icon.svg?react`, which many projects have a plugin for: the drawing as a component. */
function drawing(svg: string) {
  const [, attributes = '', inside = ''] = /<svg([^>]*)>([\s\S]*)<\/svg>/.exec(svg) ?? []
  const props = Object.fromEntries([...attributes.matchAll(/([\w:-]+)=["']([^"']*)["']/g)].filter(([, name]) => name !== 'style').map(([, name, value]) => [name === 'class' ? 'className' : name!.replace(/[-:](\w)/g, (_, c: string) => c.toUpperCase()), value]))
  return `import { createElement } from 'react'\nexport const ReactComponent = (props) => createElement('svg', { ...${JSON.stringify(props)}, ...props, dangerouslySetInnerHTML: { __html: ${JSON.stringify(inside)} } })\nexport default ReactComponent`
}

export const isAction = (code: string) => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*['"]use server['"]/.test(code)
/** Actions run on a server that isn't here. They can be called, and nothing happens. */
function actions(code: string) {
  const names = new Set<string>()
  let hasDefault = false
  for (const node of (parseAst(code, { lang: 'tsx' }) as any).body) {
    if (node.type === 'ExportDefaultDeclaration') hasDefault = true
    if (node.type !== 'ExportNamedDeclaration' || node.exportKind === 'type') continue
    if (node.declaration?.id) names.add(node.declaration.id.name)
    for (const d of node.declaration?.declarations ?? []) names.add(d.id.name)
    for (const s of node.specifiers ?? []) names.add(s.exported.name)
  }
  return `${[...names].map((n) => `export const ${n} = async () => null`).join('\n')}\n${hasDefault ? 'export default async () => null' : ''}`
}
