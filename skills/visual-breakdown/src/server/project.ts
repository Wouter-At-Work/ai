/** Finds out by itself how a repo is put together: its styles, fonts, import shortcuts and components. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { parseAst } from 'vite'
import ts from 'typescript'
import type { Listed } from '../manifest'
import { CACHE, PREVIEWS, VERSIONS } from './places'
import { findStyles, writeStyles, type Styles } from './styles'

export type Project = {
  repo: string; name: string
  /** For what is made while running. */
  cache: string
  /** Made from the repo's own: every style, and every font. */
  css: string; fonts: string
  /** Where those come from, and a file that imports all of it. */
  styles: Styles; sheets: string
  /** Import shortcuts, such as `@/*`. */
  paths: { start: string; end: string; to: string[] }[]
  components: () => Listed[]
  /** The files with a certain text in them. */
  find(text: RegExp): string[]
  /** Takes the styles from a version in another folder, or from the repo itself. Says if that makes a difference. */
  style: (shown?: { dir: string; files: Set<string> } | null) => boolean
  /** Where the example of a component is, or will be. */
  preview: (slug: string) => string
}

const glob = (repo: string, pattern: string) => [...new Bun.Glob(pattern).scanSync({ cwd: repo, onlyFiles: true })].filter((f) => !/(^|\/)(node_modules|dist|build|out|public|\.next)\//.test(f)).sort()
const kebab = (name: string) => name.replace(/([a-z\d])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase()

export async function readProject(repo: string): Promise<Project> {
  // the same for a worktree, which has another folder
  const name = kebab((JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).name ?? basename(repo)).replace(/^@/, '').replaceAll('/', '-'))
  const cache = join(CACHE, `${name}-${Bun.hash(repo).toString(36).slice(0, 6)}`)
  mkdirSync(cache, { recursive: true })
  const own = join(PREVIEWS, name)
  const sources = existsSync(join(repo, 'src')) ? join(repo, 'src') : repo

  const paths = readPaths(repo)
  const found = (path: string) => ['', '.css', '.scss'].map((e) => path + e).find((f) => existsSync(f) && !f.endsWith('/'))
  const styles = findStyles(repo, (pattern) => glob(repo, pattern), (id, from) => {
    if (id.startsWith('.')) return found(resolve(dirname(from), id))
    for (const { start, end, to } of paths) if (id.startsWith(start) && id.endsWith(end)) for (const place of to) { const at = found(place.replace('*', id.slice(start.length, id.length - end.length))); if (at) return at }
    try { return Bun.resolveSync(id, dirname(from)) } catch { return undefined }
  }, [own, join(VERSIONS, basename(cache), 'canvas')])
  const css = join(cache, 'project.css')
  const style: Project['style'] = (shown) => {
    const { main } = styles
    // the other two ways look through the folders of versions by themselves
    if (!main) return write(css, `/* ${shown ? shown.dir : repo} */\n`)
    const styled = shown && [...shown.files].some((f) => f.endsWith('.css')) && main.startsWith(`${repo}/`)
    return write(css, `@import '${styled ? join(shown.dir, main.slice(repo.length)) : main}';\n@source '${sources}';\n${shown ? `@source '${join(shown.dir, sources.slice(repo.length))}';\n` : ''}@source '${own}';\n`)
  }
  mkdirSync(own, { recursive: true })
  style()
  const sheets = join(cache, 'styles.js')
  writeStyles(sheets, css, styles)
  const fonts = join(cache, 'fonts.css')
  write(fonts, await readFonts(repo, cache))

  return {
    repo, name, cache, css, fonts, styles, sheets, paths, style,
    components() {
      const found: { name: string; file: string }[] = []
      for (const file of glob(sources, '**/*.{tsx,jsx}')) {
        if (/\.(test|spec|stories)\.|(^|\/)(page|layout|template|route|loading|error|not-found|global-error|default|opengraph-image|twitter-image|icon)\.\w+$/.test(file)) continue
        const full = join(sources, file), text = readFileSync(full, 'utf8')
        // an async component runs on a server
        for (const [, one, many] of text.matchAll(/^export (?:default )?(?:function|const|class) ([A-Z]\w*)|^export \{([^}]+)\}/gm))
          for (const n of one ? [one] : many!.split(',').map((s) => s.trim().split(/\s+as\s+/).pop()!))
            if (/^[A-Z]/.test(n) && /[a-z]/.test(n) && !new RegExp(`(const ${n}\\s*(:[^=]+)?=\\s*(createContext|[\\d'"\`\\[{]))|const ${n}\\s*=\\s*(create\\w*Route|\\w*[iI]con)\\w*[(<]|type ${n}\\b`).test(text)) found.push({ name: n, file: full.slice(repo.length + 1) })
      }
      const slugs = new Map<string, number>()
      for (const { name } of found) slugs.set(kebab(name), (slugs.get(kebab(name)) ?? 0) + 1)
      // the same name twice: the folder says which one
      return found.map(({ name, file }) => ({ name, file, slug: slugs.get(kebab(name))! > 1 ? `${kebab(basename(dirname(file)))}-${kebab(name)}` : kebab(name) })).sort((a, b) => a.name.localeCompare(b.name))
    },
    find: (text) => glob(sources, '**/*.{ts,tsx,js,jsx}').map((f) => relative(repo, join(sources, f))).filter((f) => text.test(readFileSync(join(repo, f), 'utf8'))),
    preview: (slug) => join(own, slug, 'preview.tsx'),
  }
}

/** The import shortcuts, also when they are in one of the configs that the first one refers to. */
function readPaths(repo: string): Project['paths'] {
  const first = ['tsconfig.json', 'jsconfig.json'].map((f) => join(repo, f)).find(existsSync)
  const read = (file: string) => ts.parseJsonConfigFileContent(ts.readConfigFile(file, ts.sys.readFile).config ?? {}, { ...ts.sys, readDirectory: () => [] }, dirname(file))
  const config = first && read(first)
  if (!config) return []
  const all = [config.options, ...(config.projectReferences ?? []).map((r) => ts.resolveProjectReferencePath(r)).filter(existsSync).map((f) => read(f).options)]
  return all.flatMap((options) => {
    const base = options.baseUrl ?? (options.pathsBasePath as string | undefined) ?? repo
    const list = Object.entries(options.paths ?? {}).map(([key, to]) => {
      const [start = '', end = ''] = key.split('*')
      return { start, end, to: to.map((t) => (isAbsolute(t) ? t : resolve(base, t))) }
    })
    return options.baseUrl ? [...list, { start: '', end: '', to: [join(options.baseUrl, '*')] }] : list
  }).sort((a, b) => b.start.length - a.start.length)
}

function write(path: string, text: string) {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return false
  writeFileSync(path, text)
  return true
}

/** `next/font` makes its fonts while building. This makes the same ones from what the code says. */
async function readFonts(repo: string, cache: string) {
  let faces = '', names = ''
  const all = glob(repo, '**/*.{ts,tsx,js}').map((f) => [f, readFileSync(join(repo, f), 'utf8')] as const)
  // Geist is a package that uses the same thing inside
  const geist = new Set(all.flatMap(([, code]) => [...code.matchAll(/from ['"]geist\/font\/([\w-]+)['"]/g)].map(([, name]) => `node_modules/geist/dist/${name}.js`)).filter((f) => existsSync(join(repo, f))))
  for (const file of [...all.filter(([, code]) => /from ['"]next\/font\//.test(code)).map(([f]) => f), ...geist]) {
    const code = readFileSync(join(repo, file), 'utf8')
    const google = new Map<string, string>()
    let local = ''
    for (const node of (parseAst(code, { lang: 'tsx' }) as any).body) {
      if (node.type === 'ImportDeclaration') for (const s of node.specifiers) {
        if (node.source.value === 'next/font/google') google.set(s.local.name, s.imported.name.replaceAll('_', ' '))
        if (node.source.value === 'next/font/local') local = s.local.name
      }
      for (const d of (node.type === 'ExportNamedDeclaration' ? node.declaration : node)?.declarations ?? []) {
        const call = d.init, called = call?.type === 'CallExpression' ? call.callee.name : ''
        if (!called || (called !== local && !google.has(called))) continue
        const options = plain(call.arguments[0]) ?? {}
        const say = (prop: string) => options.declarations?.find((x: any) => x.prop === prop)?.value
        const family = google.get(called) ?? say('font-family')?.replace(/['"]/g, '') ?? d.id.name
        if (options.variable) names += `  ${options.variable}: '${family}'${options.fallback ? `, ${options.fallback.join(', ')}` : ''};\n`
        if (google.has(called)) faces += await fromGoogle(family, options, cache)
        else for (const s of typeof options.src === 'string' ? [{ path: options.src }] : options.src ?? [])
          faces += `@font-face { font-family: '${family}'; font-weight: ${s.weight ?? options.weight ?? '100 900'}; font-style: ${s.style ?? options.style ?? 'normal'}; src: url('${join(dirname(join(repo, file)), s.path)}');${say('unicode-range') ? ` unicode-range: ${say('unicode-range')};` : ''} }\n`
      }
    }
  }
  return `${faces}${names && `:root {\n${names}}\n`}`
}
/** Only what is written out in full. */
function plain(node: any): any {
  if (!node) return undefined
  if (node.type === 'Literal') return node.value
  if (node.type === 'ArrayExpression') return node.elements.map(plain)
  if (node.type === 'ObjectExpression') return Object.fromEntries(node.properties.filter((p: any) => p.key).map((p: any) => [p.key.name ?? p.key.value, plain(p.value)]))
  if (/^TS(As|Satisfies)Expression$/.test(node.type)) return plain(node.expression)
}
/** Fetched once and kept. Without a connection the component shows in another font. */
async function fromGoogle(family: string, { weight, style, axes }: { weight?: string | string[]; style?: string | string[]; axes?: string[] }, cache: string) {
  const file = join(cache, `${kebab(family.replaceAll(' ', '-'))}.css`)
  if (existsSync(file)) return readFileSync(file, 'utf8')
  const weights = [weight ?? []].flat().filter((w) => w !== 'variable').sort()
  const italic = [style ?? []].flat().includes('italic')
  const range = weights.length ? weights : axes ? ['100..900'] : ['100..900']
  const ask = async (spec: string) => fetch(`https://fonts.googleapis.com/css2?family=${family.replaceAll(' ', '+')}${spec}`, { headers: { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36' }, signal: AbortSignal.timeout(4000) })
  try {
    let answer = await ask(italic ? `:ital,wght@${range.map((w) => `0,${w}`).join(';')};${range.map((w) => `1,${w}`).join(';')}` : `:wght@${range.join(';')}`)
    if (!answer.ok) answer = await ask('')
    if (!answer.ok) return ''
    // the Latin letters are enough here
    let css = (await answer.text()).split(/(?=\/\* [\w-]+ \*\/)/).filter((part) => /^\/\* latin(-ext)? \*\//.test(part)).join('')
    for (const [url] of css.matchAll(/https:\/\/[^)]+\.woff2/g)) {
      const at = join(cache, basename(url))
      writeFileSync(at, await (await fetch(url, { signal: AbortSignal.timeout(4000) })).bytes())
      css = css.replaceAll(url, at)
    }
    writeFileSync(file, css)
    return css
  } catch {
    return ''
  }
}
