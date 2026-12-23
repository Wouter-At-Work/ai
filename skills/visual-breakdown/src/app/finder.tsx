import { motion } from 'motion/react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Listed } from '../manifest'
import { FLOW } from './spring'

/** Every component of the repo. Choosing one takes it apart. */
export function Finder({ slug, alone, onClose }: { slug: string; /** There is nothing on the canvas yet. */ alone: boolean; onClose: () => void }) {
  const [all, setAll] = useState<Listed[] | null>(null)
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(0)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => { void fetch('/__breakdown/list').then((r) => r.json()).then(setAll) }, [])
  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const found = (all ?? []).filter((c) => words.every((w) => `${c.name} ${c.file}`.toLowerCase().includes(w)))
    // the start of a name says more than somewhere in a path
    const rank = (c: Listed) => { const n = c.name.toLowerCase(), w = words[0] ?? ''; return n.startsWith(w) ? 0 : n.includes(w) ? 1 : 2 }
    return words.length ? found.sort((a, b) => rank(a) - rank(b)) : found
  }, [all, query])
  const go = (i: number) => {
    setAt(i)
    document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: 'nearest' })
  }
  const choose = (c: Listed | undefined) => { if (!c) return; if (c.slug === slug) onClose(); else location.search = `?c=${c.slug}` }
  const small = { opacity: 0, scale: 0.94, filter: 'blur(6px)' }
  return (
    <motion.div
      className="bd-picker bd-finder" data-alone={alone || undefined} role="dialog" aria-label="Components" initial={small} animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
      exit={{ ...small, transition: { duration: 0.12, ease: 'easeOut' } }} transition={{ ...FLOW, opacity: { duration: 0.12 } }}
    >
      <div
        className="bd-inside"
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Escape') onClose()
          else if (e.key === 'ArrowDown') go(Math.min(rows.length - 1, at + 1))
          else if (e.key === 'ArrowUp') go(Math.max(0, at - 1))
          else if (e.key === 'Enter') choose(rows[at])
          else return
          e.preventDefault()
        }}
      >
        <input
          autoFocus value={query} placeholder={all ? `Search ${all.length} components` : 'Search'} role="combobox" aria-expanded aria-controls={id} aria-activedescendant={`${id}-${at}`} aria-label="Search components" autoComplete="off" spellCheck={false}
          onChange={(e) => { setQuery(e.target.value); setAt(0); list.current?.scrollTo(0, 0) }}
        />
        <div className="bd-list" id={id} ref={list} role="listbox" aria-label="Components">
          <div className="bd-light" data-on={rows.length ? '' : undefined} style={{ transform: `translateY(${at * 30}px)` }} />
          {rows.map((c, i) => (
            <div key={c.file + c.name} id={`${id}-${i}`} role="option" aria-selected={c.slug === slug} className="bd-row" onPointerMove={() => i !== at && setAt(i)} onClick={() => choose(c)}>
              <span>{c.name}</span>
              <small>{c.file.replace(/^src\/(components\/)?/, '').split('/').slice(0, -1).join('/')}</small>
            </div>
          ))}
          {all && !rows.length && <p>No component called “{query.trim()}”</p>}
        </div>
      </div>
    </motion.div>
  )
}
