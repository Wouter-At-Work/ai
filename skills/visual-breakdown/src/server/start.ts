/** The server for one repo. scripts/visual-breakdown.ts starts it in the background and sees to it that there is one. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { Agent } from './agent'
import { History } from './history'
import { CACHE, RUNNING, VERSIONS, type Running } from './places'
import { readProject } from './project'
import { rooms, serve } from './serve'

const { values: flags } = parseArgs({ options: { repo: { type: 'string' }, port: { type: 'string' }, origin: { type: 'string' }, model: { type: 'string' }, 'no-agent': { type: 'boolean' } } })
const project = await readProject(flags.repo!)
const id = project.cache.slice(CACHE.length + 1)

const free = (port: number) => new Promise<boolean>((then) => { const probe = createServer().once('error', () => then(false)).once('listening', () => probe.close(() => then(true))).listen(port, '127.0.0.1') })
let port = Number(flags.port ?? 5310)
if (!flags.port) while (!(await free(port)) && port < 5340) port++
const url = flags.origin ?? `http://127.0.0.1:${port}`

process.on('unhandledRejection', (error) => console.error(error)) // one component that can't be made is no reason to stop
// Versions belong to a folder of code, so a worktree has its own
const history = new History(project.repo, join(VERSIONS, id))
let agent: Agent | null = null
await serve(project, { port, origins: [`http://127.0.0.1:${port}`, `http://localhost:${port}`, ...(flags.origin ? [flags.origin] : [])], history, hire: (tell) => (agent = flags['no-agent'] || !Agent.here ? null : new Agent(history, flags.model, (folder, slug) => rooms(project, folder, slug), project.preview, tell)) }).catch((error) => { console.error(error.message); process.exit(1) })

const note = join(RUNNING, `${id}.json`)
mkdirSync(RUNNING, { recursive: true })
writeFileSync(note, JSON.stringify({ pid: process.pid, port, repo: project.repo, url } satisfies Running))
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => { agent?.stopAll(); rmSync(note, { force: true }); process.exit(0) })
console.log(`${project.repo}: ${url}`)
