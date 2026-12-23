/**
 * Works through the comments, one at a time for every component. The agent gets its own copy of the code, and its own
 * page to look at what it makes. What it leaves behind becomes a version.
 */
import { existsSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { Note } from '../manifest'
import { analyse } from './analyse'
import type { History } from './history'
import { HOME } from './places'

const LOOK = join(HOME, 'scripts/look.ts')
type Going = { note: string; stopped: boolean; stop: () => void }
export type Room = { url: string; close: () => Promise<void> }

const RULES = `You change one component of a codebase because its designer left a comment on it, on a canvas where they see it live.
You work in a separate copy of the repo. Your edits become a new version on that canvas as soon as you stop.
- Do exactly what the comment asks, with the smallest change that does it well. Leave everything else alone, also when you see other problems.
- Follow the way the code around it is written: its tokens, its helpers, its naming. Add no packages.
- Care about the details a designer sees: alignment, timing, dark mode, keyboard, reduced motion.
- Don't add tests, notes or documents, don't commit, and don't start servers. Other session or project routines, such as fetching, installing or updating tickets, don't apply here.
- Look at the result before you stop: bun ${LOOK} .look/after.png takes a picture of the component from your copy, which you can then read. Add steps to get it in the right state: click:<selector> hover:<selector> key:<name> wait:<ms> dark wide:<px>. With film at the end you get a strip of the frames after the last step, for anything that moves. It also prints errors of the page.
- When the comment can be read in two ways that lead to clearly different results, change nothing and end with one short question that starts with "QUESTION:".
- Otherwise your last message is shown under the version, as its label. Start it with what is different, for example “The button now shrinks a little while you press it.” One or two short sentences for the designer, 30 words at most, about what is different now and nothing else: not what you did, checked or saw. Plain words, no file names, no markdown, in the language of the comment.`

export class Agent {
  private going = new Map<string, Going>()

  constructor(
    private history: History, private model: string | undefined,
    /** The page of a component, from another copy of the code. */
    private open: (folder: string, slug: string) => Promise<Room>,
    private example: (slug: string) => string,
    /** Something can be seen: other words, or another version. */
    private tell: (slug: string, version?: true) => void,
  ) {}

  static get here() { return Boolean(Bun.which('claude')) }

  /** Starts with the next comment that waits, unless it is busy with this component. */
  async next(slug: string) {
    if (this.going.has(slug)) return
    const note = this.history.row(slug).notes.find((n) => n.state === 'waiting')
    if (!note) return
    const going: Going = { note: note.id, stopped: false, stop: () => {} }
    this.going.set(slug, going)
    try {
      await this.work(slug, note, going)
    } catch (error) {
      if (!going.stopped) Object.assign(note, { state: 'stuck', doing: (error as Error).message.slice(0, 300) })
    }
    this.going.delete(slug)
    this.history.store(slug)
    this.tell(slug)
    void this.next(slug)
  }
  stop(slug: string, note: string) {
    const going = this.going.get(slug)
    if (going?.note !== note) return
    going.stopped = true
    going.stop()
  }
  stopAll() { for (const going of this.going.values()) { going.stopped = true; going.stop() } }

  private async work(slug: string, note: Note & { session?: string }, going: Going) {
    const { history } = this
    const say = (doing: string) => { if (note.doing !== doing) { note.doing = doing; this.tell(slug) } }
    note.state = 'working'
    say('Getting a copy of the code')
    const folder = join(history.dir, 'agent', slug)
    let from = history.last(slug).commit
    history.checkout(folder, from)
    if (!existsSync(join(folder, 'node_modules')) && existsSync(join(history.repo, 'node_modules'))) symlinkSync(join(history.repo, 'node_modules'), join(folder, 'node_modules'))
    const room = await this.open(folder, slug)
    try {
      let prompt = note.session ? `${note.said.at(-1)!.text}\n\n(The code is at the last version again, which may have other changes too. Same rules as before.)` : this.ask(note, slug, folder)
      for (let turn = 0; turn < 3; turn++) {
        const answer = await this.run(folder, prompt, note, room.url, going, say).catch((error: Error) => {
          // Claude doesn't have that conversation any more: tell all of it again
          if (!note.session || !/no conversation found/i.test(error.message)) throw error
          delete note.session
          prompt = this.ask(note, slug, folder)
          return this.run(folder, prompt, note, room.url, going, say)
        })
        if (going.stopped) return
        const question = /(?:^|\n)\s*QUESTION:\s*([\s\S]+)$/.exec(answer)?.[1]?.trim()
        if (question) {
          note.said.push({ by: 'agent', text: question })
          note.state = 'asks'
          delete note.doing
          return
        }
        const wrong = this.broken(from, folder)
        if (wrong) { prompt = `This can't be read any more:\n${wrong}\nRepair it.`; continue }
        const version = history.finish(slug, folder, from, { title: note.said.findLast((s) => s.by === 'you')!.text, note: note.id })
        if (version === null) {
          // the same lines became something else in the meantime: once more, on top of that
          const patch = history.patch(from, folder)
          from = history.last(slug).commit
          history.checkout(folder, from)
          prompt = `While you were busy the same lines were changed, so your work didn't fit any more. The files now have those changes. Do the same again on top of them. This is what you had:\n${patch.slice(0, 20_000)}`
          continue
        }
        note.said.push({ by: 'agent', text: answer.trim() || (version ? 'Done.' : 'Nothing had to change.'), ...(version && { version: version.n }) })
        note.state = 'done'
        delete note.doing
        if (version) {
          note.versions.push(version.n)
          this.tell(slug, true)
        }
        return
      }
      throw new Error('It didn’t get to something that works')
    } finally {
      await room.close()
    }
  }

  private broken(from: string, folder: string) {
    for (const line of this.history.patch(from, folder).matchAll(/^\+\+\+ b\/(.+\.[jt]sx?)$/gm)) try { analyse(readFileSync(join(folder, line[1]!), 'utf8'), line[1]!) } catch (error) { return `${line[1]}: ${(error as Error).message.slice(0, 1500)}` }
  }

  private ask(note: Note & { about?: string }, slug: string, folder: string) {
    const { spot } = note
    let place = 'The comment is about the component as a whole.'
    if (spot) {
      const lines = existsSync(join(folder, spot.file)) ? readFileSync(join(folder, spot.file), 'utf8').split('\n') : []
      place = `The comment is on “${spot.name}”: the <${spot.tag}> in ${spot.component}, ${spot.file}:${spot.line}${spot.nth ? `, number ${spot.nth + 1} of those on the page` : ''}, at ${Math.round(spot.x * 100)}% from its left and ${Math.round(spot.y * 100)}% from its top.\n\n${lines.slice(Math.max(0, spot.line - 4), spot.line + 14).map((l, i) => `${Math.max(1, spot.line - 3) + i}: ${l}`).join('\n')}`
    }
    const later = note.said.slice(1).map((s) => `${s.by === 'you' ? 'The designer' : 'You'}: ${s.text}`).join('\n')
    return `The comment:\n${note.said[0]!.text}\n\n${later && `What was said after that. What you did then is in the code already; the last thing is what is asked now:\n${later}\n\n`}${place}${note.about ? `\n\nWhat that element is on the page right now:\n${note.about}` : ''}\n\nThe canvas shows the component with this example, which is not part of the repo and can't be changed:\n${readFileSync(this.example(slug), 'utf8').slice(0, 4000)}`
  }

  private async run(folder: string, prompt: string, note: Note & { session?: string }, page: string, going: Going, say: (doing: string) => void) {
    const args = [
      '-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits', '--setting-sources', 'project,local', '--strict-mcp-config', '--disable-slash-commands',
      '--tools', 'Read,Edit,Write,Grep,Glob,Bash', '--allowedTools', 'Read', 'Edit', 'Write', 'Grep', 'Glob', `Bash(bun ${LOOK}:*)`, '--append-system-prompt', RULES,
      ...(this.model ? ['--model', this.model] : []), ...(note.session ? ['--resume', note.session] : []),
    ]
    // a Claude that was started by another one behaves differently
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT|ANTHROPIC_(MODEL|SMALL))/.test(key)))
    const run = Bun.spawn(['claude', ...args], { cwd: folder, env: { ...env, BREAKDOWN_PAGE: page }, stdin: Buffer.from(prompt), stdout: 'pipe', stderr: 'pipe' })
    going.stop = () => run.kill()
    const wrong = new Response(run.stderr).text()
    say('Reading')
    let rest = '', answer = '', error = ''
    const read = (line: string) => {
      let m: any
      try { m = JSON.parse(line) } catch { return }
      if (m.session_id) note.session = m.session_id
      if (m.type === 'assistant') for (const part of m.message.content) if (part.type === 'tool_use') {
        const file = String(part.input?.file_path ?? '').split('/').pop()
        if (/\.png$/.test(file!)) say('Looking at the result')
        else if (part.name === 'Read') say(`Reading ${file}`)
        else if (/Edit|Write/.test(part.name)) say(`Changing ${file}`)
        else if (part.name === 'Bash') say('Taking a picture')
        else say('Searching the code')
      }
      if (m.type === 'result') m.is_error || m.subtype !== 'success' ? (error = m.result || m.errors?.join(' ') || m.subtype) : (answer = m.result ?? '')
    }
    const text = new TextDecoder()
    for await (const part of run.stdout as unknown as AsyncIterable<Uint8Array>) {
      const lines = (rest + text.decode(part, { stream: true })).split('\n')
      rest = lines.pop()!
      lines.forEach(read)
    }
    read(rest)
    const code = await run.exited
    if (going.stopped) return ''
    if (error || code) throw new Error(error || (await wrong).trim().slice(-300) || `The agent stopped with ${code}`)
    return answer
  }
}
