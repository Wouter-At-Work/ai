/**
 * The versions of every component. They are commits in a git repo of this tool, next to the real one, which is only read.
 * Each component has its own row of versions. A version is on the canvas without being in the real code: the files that
 * differ are taken from a folder with that version in it.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Note, Version, Work } from '../manifest'

type Row = {
  versions: (Version & { commit: string; /** What it was built on, see out below. */ out: string })[]; notes: (Note & { session?: string; about?: string })[]; shown: number; kept: number
  /** The real code as it was when it was last taken in. */
  code: string
  /** The code as it would be without anything that was saved here: only what was changed by others. */
  out: string
}
export type Shown = { slug: string; dir: string; files: Set<string> }

export class History {
  readonly dir: string
  private rows = new Map<string, Row>()

  constructor(readonly repo: string, dir: string) {
    this.dir = dir
    mkdirSync(join(dir, 'rows'), { recursive: true })
    if (!existsSync(join(dir, 'git/HEAD'))) {
      this.git(['init', '-q', '--bare', join(dir, 'git')], { GIT_DIR: undefined })
      writeFileSync(join(dir, 'git/info/exclude'), ['node_modules', '.next', '.turbo', '.vercel', 'dist', 'build', 'out', 'coverage', '.env*', '.DS_Store', '.look', '*.breakdown-tmp', ''].join('\n'))
    }
  }

  private git(args: string[], env: Record<string, string | undefined> = {}, input?: string | Uint8Array) {
    const who = { GIT_AUTHOR_NAME: 'breakdown', GIT_AUTHOR_EMAIL: 'breakdown@localhost', GIT_COMMITTER_NAME: 'breakdown', GIT_COMMITTER_EMAIL: 'breakdown@localhost' }
    const done = Bun.spawnSync(['git', '-c', 'core.autocrlf=false', '-c', 'gc.auto=0', ...args], {
      env: { ...process.env, ...who, GIT_DIR: join(this.dir, 'git'), GIT_CONFIG_GLOBAL: '/dev/null', ...env } as Record<string, string>, stdin: input === undefined ? 'ignore' : Buffer.from(input), stdout: 'pipe', stderr: 'pipe',
    })
    return { ok: done.exitCode === 0, code: done.exitCode, text: done.stdout.toString(), bytes: done.stdout, error: done.stderr.toString().trim() }
  }
  private must(...args: Parameters<History['git']>) {
    const done = this.git(...args)
    if (!done.ok) throw new Error(`git ${args[0][0]}: ${done.error}`)
    return done.text.trim()
  }
  /** Everything in a folder, as one commit. The folder itself stays as it is. */
  private take(folder: string, index: string, parent?: string) {
    const env = { GIT_WORK_TREE: folder, GIT_INDEX_FILE: join(this.dir, index) }
    this.must(['add', '-A', '.'], env)
    const tree = this.must(['write-tree'], env)
    if (parent && this.tree(parent) === tree) return parent
    return this.must(['commit-tree', tree, ...(parent ? ['-p', parent] : []), '-m', index])
  }
  tree = (commit: string) => this.must(['rev-parse', `${commit}^{tree}`])
  between = (a: string, b: string) => this.git(['diff', '--name-only', '--no-renames', '-z', a, b]).text.split('\0').filter(Boolean)
  /** The text of a file in a version. Null when it isn't there. */
  content(commit: string, file: string) {
    const got = this.git(['cat-file', 'blob', `${commit}:${file}`])
    return got.ok ? new Uint8Array(got.bytes) : null
  }
  /** A version with other text in some files. */
  private withFiles(commit: string, files: Map<string, string>) {
    const env = { GIT_INDEX_FILE: join(this.dir, 'index-files') }
    this.must(['read-tree', commit], env)
    for (const [file, text] of files) this.must(['update-index', '--add', '--cacheinfo', `100644,${this.must(['hash-object', '-w', '--stdin'], {}, text)},${file}`], env)
    return this.must(['commit-tree', this.must(['write-tree'], env), '-p', commit, '-m', 'values'])
  }

  /** The real code as it is now. */
  code(row?: Row) { return this.take(this.repo, 'index-code', row?.code) }

  row(slug: string): Row {
    let row = this.rows.get(slug)
    if (row) return row
    const file = join(this.dir, 'rows', `${slug}.json`)
    if (existsSync(file)) {
      row = JSON.parse(readFileSync(file, 'utf8')) as Row
      // from before an answer said which version came with it
      for (const note of row.notes) if (note.versions.length && !note.said.some((s) => s.version !== undefined)) {
        const answers = note.said.filter((s) => s.by === 'agent').slice(-note.versions.length)
        answers.forEach((s, i) => { s.version = note.versions.at(i - answers.length)! })
      }
      // whatever was being done stopped together with the server
      for (const note of row.notes) if (note.state === 'working' || note.state === 'waiting') Object.assign(note, { state: 'stuck', doing: 'It stopped when Breakdown was closed' })
    } else {
      const code = this.code()
      row = { versions: [{ n: 0, title: 'Where you started', by: 'code', at: Date.now(), commit: code, out: code }], notes: [], shown: 0, kept: 0, code, out: code }
    }
    this.rows.set(slug, row)
    return row
  }
  store(slug: string) { writeFileSync(join(this.dir, 'rows', `${slug}.json`), JSON.stringify(this.rows.get(slug))) }
  version = (row: Row, n: number) => row.versions.find((v) => v.n === n) ?? row.versions.at(-1)!
  last = (slug: string) => this.row(slug).versions.at(-1)!

  add(slug: string, commit: string, what: Pick<Version, 'title' | 'by' | 'note'>, out = this.row(slug).out) {
    const row = this.row(slug)
    const version = { ...what, n: row.versions.at(-1)!.n + 1, at: Date.now(), commit, out }
    row.versions.push(version)
    // nothing may ever throw this away
    this.must(['update-ref', `refs/rows/${slug}/${version.n}`, commit])
    this.store(slug)
    return version
  }

  /** Changes that were made in the real code by something else come into the row too. Says if there were any. */
  sync(slug: string) {
    const row = this.row(slug), code = this.code(row)
    if (code === row.code) return false
    const head = row.versions.at(-1)!, wasLast = row.shown === head.n, wasKept = row.kept === head.n
    // where both changed the same line, the real code wins
    const merged = this.git(['merge-tree', '--write-tree', '-X', 'theirs', `--merge-base=${row.code}`, head.commit, code])
    const tree = merged.text.split('\n')[0]!.trim()
    const alone = this.git(['merge-tree', '--write-tree', '-X', 'theirs', `--merge-base=${row.code}`, row.out, code])
    if (alone.code === 0) {
      row.out = this.must(['commit-tree', alone.text.split('\n')[0]!.trim(), '-p', row.out, '-m', 'outside'])
      this.must(['update-ref', `refs/outside/${slug}`, row.out])
    }
    row.code = code
    if (merged.code !== 0 || tree === this.tree(head.commit)) { this.store(slug); return false }
    const next = this.add(slug, this.must(['commit-tree', tree, '-p', head.commit, '-p', code, '-m', 'code']), { title: 'Changed in the code', by: 'code' })
    if (wasLast) row.shown = next.n
    if (wasKept) row.kept = next.n
    this.store(slug)
    return true
  }

  /** What is on the canvas becomes the last version: an older one that was brought back, and the values that were tried. */
  freeze(slug: string, files: Map<string, string>, title: string) {
    const row = this.row(slug), shown = this.version(row, row.shown)
    let at = shown
    if (shown !== row.versions.at(-1)) at = this.add(slug, this.upToDate(row, shown), { title: `Back to “${shown.title}”`, by: 'you' }) as typeof shown
    // it looks the same as the one it came from
    const picture = join(this.dir, 'rows', `${slug}-${shown.n}.thumb`)
    if (at !== shown && existsSync(picture)) copyFileSync(picture, join(this.dir, 'rows', `${slug}-${at.n}.thumb`))
    if (files.size) at = this.add(slug, this.withFiles(this.upToDate(row, at), files), { title, by: 'you' }) as typeof shown
    row.shown = at.n
    this.store(slug)
    return at
  }

  /** A folder with a version in it. */
  checkout(folder: string, commit: string) {
    const env = { GIT_WORK_TREE: folder, GIT_INDEX_FILE: join(this.dir, `index-${folder.split('/').pop()}`) }
    mkdirSync(folder, { recursive: true })
    this.must(['read-tree', '--reset', '-u', commit], env)
    this.must(['clean', '-fdq'], env)
    this.must(['checkout-index', '-a', '-f', '-q'], env)
    return folder
  }
  /** A version together with what changed in the real code after it. */
  private upToDate(row: Row, version: Row['versions'][number]) {
    if (version.out === row.out) return version.commit
    const merged = this.git(['merge-tree', '--write-tree', '-X', 'ours', `--merge-base=${version.out}`, version.commit, row.out])
    if (merged.code !== 0) return version.commit
    return this.must(['commit-tree', merged.text.split('\n')[0]!.trim(), '-p', version.commit, '-p', row.out, '-m', 'up to date'])
  }
  /** Takes the real code as it is, without a version of its own: it was just written from one. */
  settle(slug: string, kept: number, shown = kept) {
    const row = this.row(slug)
    Object.assign(row, { code: this.code(row), kept, shown })
    this.store(slug)
  }
  /** What the real code has to become to be the last version. */
  toWrite(slug: string) {
    const row = this.row(slug), head = this.upToDate(row, row.versions.at(-1)!)
    return new Map(this.between(row.code, head).map((file) => [file, this.content(head, file)] as const))
  }

  /** The files of the shown version that aren't in the real code like that. */
  show(slug: string): Shown {
    const row = this.row(slug), commit = this.upToDate(row, this.version(row, row.shown))
    const files = new Set(this.between(row.code, commit))
    const dir = join(this.dir, 'canvas', slug)
    if (files.size) this.checkout(dir, commit)
    return { slug, dir, files }
  }

  /** What the agent made, on top of the last version: that may have become another one while it was busy. Null when they clash. */
  finish(slug: string, folder: string, from: string, what: Pick<Version, 'title' | 'note'>) {
    const made = this.take(folder, `index-${folder.split('/').pop()}`, from)
    if (made === from) return undefined
    const row = this.row(slug), head = row.versions.at(-1)!
    let commit = made
    if (head.commit !== from) {
      const merged = this.git(['merge-tree', '--write-tree', `--merge-base=${from}`, head.commit, made])
      if (merged.code !== 0) return null
      commit = this.must(['commit-tree', merged.text.split('\n')[0]!.trim(), '-p', head.commit, '-p', made, '-m', 'agent'])
    }
    const follow = row.shown === head.n
    const version = this.add(slug, commit, { ...what, by: 'agent' }, head.out)
    if (follow) row.shown = version.n
    this.store(slug)
    return version
  }
  /** What an agent changed so far. */
  patch = (from: string, folder: string) => this.git(['diff', from], { GIT_WORK_TREE: folder, GIT_INDEX_FILE: join(this.dir, `index-${folder.split('/').pop()}`) }).text

  work(slug: string, agent: boolean): Work {
    const { notes, versions, shown, kept } = this.row(slug)
    return { notes: notes.map(({ session: _, about: _a, ...n }) => n), versions: versions.map(({ commit: _, out: _o, ...v }) => v), shown, kept, agent }
  }
  forget(folder: string) { rmSync(folder, { recursive: true, force: true }) }
}
