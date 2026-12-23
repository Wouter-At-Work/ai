/** Where things are. What belongs to someone's own code stays out of this folder, which may be shared. */
import { homedir } from 'node:os'
import { join } from 'node:path'

/** This tool. */
export const HOME = join(import.meta.dirname, '../..')
export const DATA = process.env.VISUAL_BREAKDOWN_DATA ?? join(process.env.XDG_DATA_HOME ?? join(homedir(), '.local/share'), 'visual-breakdown')
/** The example of every component, as a file that anyone can change. */
export const PREVIEWS = join(DATA, 'previews')
/** Threads and versions. */
export const VERSIONS = join(DATA, 'versions')
/** Can be thrown away: it is made again. */
export const CACHE = join(DATA, 'cache')
/** One file for every server that runs. */
export const RUNNING = join(DATA, 'running')
export type Running = { pid: number; port: number; repo: string; url: string }
