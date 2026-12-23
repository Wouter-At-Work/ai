#!/usr/bin/env bun
/**
 * Takes a component apart on a canvas in the browser. Starts a server in the background when there is none for this repo yet.
 *
 *   visual-breakdown.ts [component]            open it; a file or a name, or nothing for the list of all of them
 *   visual-breakdown.ts --look <component> [picture.png] [steps]
 *                                              a picture of the component as the canvas shows it; the steps are in look.ts
 *   visual-breakdown.ts --list                 the servers that run
 *   visual-breakdown.ts --stop                 stop them, or only the one of --repo
 *
 *   --repo <path>      which code; else that of the file, else the folder you are in, else the last one
 *   --no-open          print the address instead of opening the browser
 *   --no-agent         comments only wait
 *   --model <name>     the model that works on the comments
 *   --port <number>    5310, or the first free one after it
 *   --origin <url>     also allow this https address, such as that of a tunnel
 * The last four only count when the server starts.
 */
import { existsSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { DATA, HOME, RUNNING, type Running } from '../src/server/places'

const stop = (text: string): never => { console.error(`visual-breakdown: ${text}`); process.exit(1) }
const { values: flags, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        look: { type: 'boolean' }, list: { type: 'boolean' }, stop: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, repo: { type: 'string' },
        'no-open': { type: 'boolean' }, 'no-agent': { type: 'boolean' }, model: { type: 'string' }, port: { type: 'string' }, origin: { type: 'string' },
      },
    })
  } catch (error) { return stop((error as Error).message) }
})()
if (flags.help) {
  console.log(readFileSync(import.meta.path, 'utf8').split('*/')[0]!.replace(/^#!.*\n\/\*\*\n/, '').replace(/^ \* ?/gm, ''))
  process.exit(0)
}
// a name can have spaces in it, and what comes after it is for look.ts
const end = flags.look ? positionals.findIndex((p) => /\.png$|^(click|hover|key|wait|wide):|^(dark|film)$/.test(p)) : -1
const wanted = positionals.slice(0, end < 0 ? undefined : end).join(' ') || undefined, steps = end < 0 ? [] : positionals.slice(end)

const full = (path: string) => resolve(path.replace(/^~(?=\/|$)/, homedir()))
const above = (path: string): string | undefined => (existsSync(join(path, 'package.json')) ? path : dirname(path) === path ? undefined : above(dirname(path)))
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const answers = async ({ port }: Running) => { try { return (await fetch(`http://127.0.0.1:${port}/__breakdown/list`, { signal: AbortSignal.timeout(5000) })).ok } catch { return false } }
const running = () => (existsSync(RUNNING) ? readdirSync(RUNNING) : []).flatMap((file) => {
  const one = JSON.parse(readFileSync(join(RUNNING, file), 'utf8')) as Running
  if (alive(one.pid)) return [one]
  rmSync(join(RUNNING, file), { force: true }) // it was killed
  return []
})

// ---- which repo

const last = join(DATA, 'last')
const isFile = Boolean(wanted && /\.[jt]sx$/.test(wanted))
const at = isFile ? [full(wanted!), ...(flags.repo ? [join(full(flags.repo), wanted!)] : [])] : []
const found = at.find((path) => existsSync(path)), file = found && realpathSync(found)
if (isFile && !file) stop(`there is no file ${at.join(' or ')}`)
const here = above(process.cwd())
const place = flags.repo ? full(flags.repo) : file ? above(dirname(file)) : here && realpathSync(here) !== realpathSync(HOME) ? here : existsSync(last) ? readFileSync(last, 'utf8') : undefined

if (flags.list || flags.stop) {
  const some = running().filter((one) => !flags.stop || !flags.repo || one.repo === realpathSync(place!))
  if (!some.length) console.log('visual-breakdown: nothing is running')
  for (const one of some) {
    let word = ''
    if (flags.stop) {
      // only when it is really ours: the number may belong to something else by now
      if (/server\/start\.ts/.test(Bun.spawnSync(['ps', '-p', String(one.pid), '-o', 'args=']).stdout.toString())) process.kill(one.pid, 'SIGTERM')
      const until = Date.now() + 10_000
      while (alive(one.pid) && Date.now() < until) await Bun.sleep(50)
      word = alive(one.pid) ? `still busy, stop process ${one.pid} by hand: ` : 'stopped '
    }
    console.log(`${word}${one.repo}  ${one.url}`)
  }
  process.exit(0)
}
if (!place || !existsSync(join(place, 'package.json'))) stop(place ? `there is no package.json in ${place}` : 'which repo? Add --repo <path>, or run this in one')
const repo = realpathSync(place!)

// ---- the server

const git = Bun.which('git') ? /(\d+)\.(\d+)/.exec(Bun.spawnSync(['git', '--version']).stdout.toString()) : null
if (!git || Number(git[1]) * 1000 + Number(git[2]) < 2043) stop(`git 2.43 or newer is needed for the versions${git ? `, this is ${git[0]}` : ''}`)

let server = running().find((one) => one.repo === repo)
if (server && !(await answers(server))) stop(`the server for ${repo} (process ${server.pid}) doesn't answer. Stop it by hand and try again`)
if (!server) {
  if (!existsSync(join(HOME, 'node_modules/vite'))) {
    console.log('visual-breakdown: installing what it needs, only this first time')
    if (Bun.spawnSync(['bun', 'install', '--frozen-lockfile'], { cwd: HOME, stdout: 'ignore', stderr: 'inherit' }).exitCode) stop('bun install failed')
  }
  mkdirSync(DATA, { recursive: true })
  const path = join(DATA, `server-${basename(repo)}.log`)
  rmSync(path, { force: true })
  const log = openSync(path, 'a')
  const args = ['--repo', repo, ...(['port', 'origin', 'model'] as const).flatMap((name) => (flags[name] ? [`--${name}`, flags[name]] : [])), ...(flags['no-agent'] ? ['--no-agent'] : [])]
  const child = Bun.spawn(['bun', join(HOME, 'src/server/start.ts'), ...args], { cwd: HOME, stdin: 'ignore', stdout: log, stderr: log, detached: true })
  child.unref()
  const until = Date.now() + 60_000
  while (!(server = running().find((one) => one.pid === child.pid))) {
    if (!alive(child.pid) || child.exitCode !== null || Date.now() > until) stop(`it didn't start:\n${readFileSync(path, 'utf8').trim().split('\n').slice(-12).join('\n')}`)
    await Bun.sleep(100)
  }
} else if (flags.port || flags.origin || flags.model || flags['no-agent']) console.log('visual-breakdown: it was running already, so --port, --origin, --model and --no-agent do nothing. Use --stop first')
writeFileSync(last, repo)

// ---- which component

const local = `http://127.0.0.1:${server!.port}`
type Listed = { name: string; file: string; slug: string }
const all = (await (await fetch(`${local}/__breakdown/list`)).json()) as Listed[]
const same = (name: string) => name.toLowerCase().replace(/[^a-z\d]/g, '')
const component = !wanted ? undefined
  : file ? all.find((c) => join(repo, c.file) === file)
  : all.find((c) => c.slug === wanted) ?? all.find((c) => same(c.name) === same(wanted))
if (wanted && !component) {
  const near = all.filter((c) => same(c.name).includes(same(file ? basename(file).replace(/\.\w+$/, '') : wanted)) || same(wanted).includes(same(c.name))).slice(0, 8)
  stop(`${file ? `${relative(repo, file)} exports no component that can be shown` : `there is no component called ${wanted} in ${repo}`}${near.length ? `. Close to it: ${near.map((c) => c.slug).join(', ')}` : ''}`)
}

if (flags.look) {
  if (!component) stop('--look needs a component')
  const answer = (await (await fetch(`${local}/__breakdown/open?c=${component!.slug}`)).json()) as { preview: string; file: string; error?: string }
  if (answer.error) stop(answer.error)
  console.log(`Example: ${answer.file}`)
  const look = Bun.spawn(['bun', join(HOME, 'scripts/look.ts'), ...steps], { env: { ...process.env, BREAKDOWN_PAGE: `${local}/live.html?p=${encodeURIComponent(answer.preview)}` }, stdout: 'inherit', stderr: 'inherit' })
  process.exit(await look.exited)
}

const address = `${server!.url}/${component ? `?c=${component.slug}` : ''}`
if (!flags['no-open']) {
  const open = process.platform === 'darwin' ? 'open' : ['xdg-open', 'wslview'].find((name) => Bun.which(name))
  if (open) Bun.spawn([open, address], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore', detached: true }).unref()
}
console.log(`${component ? component.name : `${all.length} components`}: ${address}\nSave writes in ${repo}`)
process.exit(0)
