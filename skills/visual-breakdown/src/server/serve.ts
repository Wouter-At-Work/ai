/** Starts the development server of the canvas for one copy of a repo. */
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createServer, type Plugin } from 'vite'
import type { Agent, Room } from './agent'
import type { History } from './history'
import { breakdown, isAction } from './plugin'
import { DATA, HOME, VERSIONS } from './places'
import { readProject, type Project } from './project'

type Options = { port: number; origins: string[]; history: History | null; hire: (tell: (slug: string, version?: true) => void) => Agent | null; /** Only this one file is opened. */ only?: string }

export async function serve(project: Project, { port, origins, history, hire, only }: Options) {
  const { repo } = project
  // Of a Next app only what runs in the browser: the rest needs packages that can't be there
  const files = only ? [only] : [...new Set(project.components().map((c) => join(repo, c.file)))]
  const client = files.filter((f) => /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*['"]use client['"]/.test(readFileSync(f, 'utf8')))
  const modules = join(repo, 'node_modules')
  useSassOf(repo)
  const sass = { loadPaths: [repo, join(repo, 'src'), modules], quietDeps: true, logger: { warn() {} }, importers: [{ findFileUrl: (id: string) => sheetOf(project, id) }] }
  const server = await createServer({
    configFile: false,
    root: HOME,
    logLevel: only ? 'error' : 'info',
    cacheDir: join(project.cache, 'vite'),
    plugins: [breakdown(project, origins, history, hire), react(), ...(project.styles.main ? [tailwindcss(), packageUrls(project)] : [])],
    envDir: repo,
    css: { postcss: { plugins: project.styles.three?.plugins ?? [] }, preprocessorOptions: { scss: sass, sass } },
    define: { 'process.env': {} },
    resolve: { dedupe: ['react', 'react-dom'] },
    publicDir: existsSync(join(repo, 'public')) ? join(repo, 'public') : false,
    // the packages the components use, prepared once instead of one by one while they are opened
    optimizeDeps: {
      entries: [join(HOME, 'src/app/live.tsx'), ...(client.length ? client : files)],
      include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      rolldownOptions: { plugins: [{ name: 'server-stays-out', load: (id: string) => (id.startsWith(`${repo}/`) && !id.includes('/node_modules/') && isAction(readFileSync(id.split('?')[0]!, 'utf8')) ? 'export {}' : null) }] },
    },
    server: {
      host: '127.0.0.1', port, strictPort: port > 0, hmr: only ? false : { overlay: false },
      allowedHosts: origins.map((o) => new URL(o).hostname),
      fs: { allow: [HOME, DATA, repo, workspace(repo), ...(existsSync(modules) ? [realpathSync(modules)] : [])] },
      // versions are put on the canvas by plugin.ts, all at once; what an agent writes only matters for its own page
      watch: { ignored: only ? [`${VERSIONS}/**/git/**`, `${VERSIONS}/**/canvas/**`] : [`${VERSIONS}/**`] },
    },
  })
  await server.listen()
  return server
}

/** Tailwind makes one stylesheet of everything that is imported. That one isn't in the repo, so a font from a package can't be found from there. */
const packageUrls = (project: Project): Plugin => ({
  name: 'breakdown:urls', enforce: 'pre',
  async transform(code, id) {
    if (id.split('?')[0] !== project.css) return null
    const found = new Map<string, string>()
    for (const [, said] of code.matchAll(/url\(\s*["']?([@~\w][^"')]*)["']?\s*\)/g)) {
      if (/^[\w-]+:/.test(said!) || found.has(said!)) continue
      const at = await this.resolve(said!.replace(/^~(?!\/)/, ''), join(project.repo, 'package.json'))
      if (at) found.set(said!, at.id)
    }
    return found.size ? { code: code.replace(/(url\(\s*["']?)([@~\w][^"')]*)/g, (all, start: string, said: string) => (found.has(said) ? start + found.get(said) : all)), map: null } : null
  },
})

/** What Sass removes over the years, older styles still use. So a repo gets the Sass it was written for. */
function useSassOf(repo: string) {
  const own = ['sass/sass.node.mjs', 'sass-embedded/dist/lib/index.mjs'].map((f) => join(repo, 'node_modules', f)).find(existsSync)
  const ours = realpathSync(join(HOME, 'node_modules/sass/sass.node.mjs'))
  if (own) Bun.plugin({ name: 'sass-of-repo', setup: (build) => { build.onLoad({ filter: new RegExp(`^${ours.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }, () => ({ contents: `export * from ${JSON.stringify(own)}`, loader: 'js' })) } })
}

/** A stylesheet that is imported with a shortcut of the repo, or counted from its folder. */
function sheetOf({ repo, paths }: Project, id: string) {
  const there = (full: string) => ['', '.scss', '.sass', '.css', '/index.scss', '/_index.scss'].some((e) => existsSync(full + e) || existsSync(join(dirname(full + e), `_${basename(full + e)}`)))
  const places = [...(id.startsWith('/') ? [join(repo, id)] : []), ...paths.filter((p) => p.start && id.startsWith(p.start) && id.endsWith(p.end)).flatMap((p) => p.to.map((t) => t.replace('*', id.slice(p.start.length, id.length - p.end.length))))]
  const found = places.find(there)
  return found ? pathToFileURL(found) : null
}

/** The folder of all packages, when the repo is one of several. */
function workspace(repo: string) {
  for (let at = dirname(repo); at !== dirname(at); at = dirname(at)) if (existsSync(join(at, 'pnpm-workspace.yaml')) || (existsSync(join(at, 'package.json')) && JSON.parse(readFileSync(join(at, 'package.json'), 'utf8')).workspaces)) return at
  return repo
}

/** Where the browser finds a file that is outside of the root. */
const address = (path: string) => `/@fs${path}`

/** A second one, for the copy an agent works in. */
export async function rooms(real: Project, folder: string, slug: string): Promise<Room> {
  // its settings may come from a folder above the real one
  const paths = real.paths.map((p) => ({ ...p, to: p.to.map((t) => (t.startsWith(`${real.repo}/`) ? folder + t.slice(real.repo.length) : t)) }))
  const project = { ...(await readProject(folder)), paths }
  const file = project.components().find((c) => c.slug === slug)?.file
  const server = await serve(project, { port: 0, origins: [], history: null, hire: () => null, only: file ? join(folder, file) : project.preview(slug) })
  const { port } = server.httpServer!.address() as { port: number }
  return { url: `http://127.0.0.1:${port}/live.html?p=${encodeURIComponent(address(project.preview(slug)))}`, close: () => server.close() }
}
