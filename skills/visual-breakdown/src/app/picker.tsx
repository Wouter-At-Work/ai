import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { type Group, type Setting, type Token, type Value } from '../manifest'
import { hexOf } from './color'
import { useSize } from './flow'
import { Icon } from './icons'
import { FLOW } from './spring'

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i
const MANY = 40 // more standard tokens than this stay folded until you ask or search

type Row = { key: string; to: Setting; name: string; note: string; token?: Token; swatch?: string }

type Props = {
  value: Value; group: Group; setting: Setting; size: number; tokens: Token[]; optional: boolean
  onTry: (to: Setting | null) => void
  onPick: (to: Setting) => void
  onClose: () => void
}
const WIDTH = 272

/** The box around the list. It comes out of its field, and moves on to the next field when that one is opened. */
export function Picker({ anchor, opening, ...props }: Props & { anchor: DOMRect; /** Another number every time a list is opened: each starts afresh. */ opening: number }) {
  const [ref, size] = useSize()
  const middle = anchor.x + anchor.width / 2
  const height = size?.h ?? 0
  // Above the field, but beside the part it changes: you want to see that one
  const [center, setCenter] = useState<number | null>(null)
  useLayoutEffect(() => {
    const h = ref.current!.offsetHeight
    const inside = (x: number) => Math.max(12 + WIDTH / 2, Math.min(innerWidth - 12 - WIDTH / 2, x))
    const card = document.querySelector('.bd-card[data-chosen]')?.getBoundingClientRect()
    const free = (x: number) => !card || x + WIDTH / 2 <= card.left || x - WIDTH / 2 >= card.right || anchor.y - 10 - h >= card.bottom
    const spots = [middle, ...(card ? [card.left - 12 - WIDTH / 2, card.right + 12 + WIDTH / 2] : [])].map(inside).filter(free)
    setCenter(spots.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? inside(middle))
  }, [anchor])
  const x = (center ?? middle) - WIDTH / 2
  const small = { opacity: 0, scale: 0.9, filter: 'blur(6px)' }
  return (
    <motion.div
      className="bd-picker" data-kind={props.value.kind} role="dialog" aria-label={`${props.value.label}: tokens`}
      style={{ bottom: innerHeight - anchor.y + 10, transformOrigin: `${middle - x}px calc(100% + 24px)` }}
      initial={false} animate={center === null ? { ...small, x } : { opacity: 1, scale: 1, filter: 'blur(0px)', x, height }}
      exit={{ ...small, transition: { duration: 0.12, ease: 'easeOut' } }} transition={{ ...FLOW, opacity: { duration: 0.12 } }}
    >
      <div ref={ref} className="bd-measure">
        <AnimatePresence initial={false} mode="popLayout">
          <motion.div key={opening} className="bd-inside" initial={{ opacity: 0, filter: 'blur(4px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, filter: 'blur(4px)' }} transition={{ duration: 0.14 }}>
            <Tokens {...props} />
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  )
}

/** The tokens that fit a value. Pointing at one tries it on the component, choosing one keeps it. */
function Tokens({ value, group, setting, size, tokens, optional, onTry, onPick, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [at, setAt] = useState(-1)
  const [all, setAll] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const glide = useRef<HTMLDivElement>(null)
  const here = useIsPresent()
  const id = useId()
  const sized = group === 'space' || group === 'radius' || group === 'text'

  const { rows, searching, own, folded } = useMemo(() => {
    const words = query.trim().toLowerCase()
    const fits = tokens.filter((t) =>
      (!sized || t.name === 'full' || (t.px! >= (value.min ?? 0) && t.px! <= (value.max ?? 1000)))
      && !(optional && t.name === 'none')
      && (!words || t.name.includes(words) || (sized && String(t.px) === words.replace(/px$/, ''))))
    const mine = fits.filter((t) => t.own), standard = fits.filter((t) => !t.own)
    const fold = !words && !all && standard.length > MANY && standard.every((t) => t.name !== setting)
    const row = (t: Token): Row => ({
      key: t.name, to: t.name, name: t.name, token: t,
      note: sized ? (t.name === 'full' ? 'round' : `${t.px}px`) : group === 'color' ? hexOf(t.value) : '',
    })
    const rows: Row[] = []
    if (optional && !words) rows.push({ key: '', to: '', name: 'None', note: '' })
    if (group === 'color' && HEX.test(words)) {
      const to = `#${words.replace('#', '')}`
      rows.push({ key: 'free', to, name: `Use ${to}`, note: '', swatch: to })
    }
    const n = Number(words.replace(/px$/, '').replace(',', '.'))
    if (sized && words && Number.isFinite(n) && n >= (value.min ?? 0) && n <= (value.max ?? 1000)) rows.push({ key: 'free', to: n, name: `Use ${n}px`, note: 'no token' })
    rows.push(...mine.map(row), ...(fold ? [] : standard).map(row))
    if (sized && words) {
      // Typing means a size: first the token with that size, then the size itself. Only `1.5` is more likely a name.
      const rank = (r: Row) => (r.token?.px === n ? 0 : r.name === words && !Number.isInteger(n) ? 1 : !r.token ? 2 : 3)
      rows.sort((a, b) => rank(a) - rank(b))
    }
    return { rows, searching: Boolean(words), own: mine.length, folded: fold ? standard.length : 0 }
  }, [query, all, tokens, value, group, setting, sized, optional])

  useLayoutEffect(() => {
    const list = box.current!.querySelector<HTMLElement>('.bd-list')!
    const row = list.querySelector<HTMLElement>('[aria-selected=true]')
    if (row) list.scrollTop = row.offsetTop - list.clientHeight / 2 + row.offsetHeight / 2
    box.current!.querySelector('input')!.focus({ preventScroll: true })
  }, [])
  // One light that slides from row to row
  useLayoutEffect(() => {
    const light = glide.current!, row = document.getElementById(`${id}-${at}`)
    if (!row) return void light.removeAttribute('data-on')
    if (!light.hasAttribute('data-on')) light.style.transition = 'opacity 100ms'
    light.style.transform = `translateY(${row.offsetTop}px)`
    void light.offsetTop
    light.style.transition = ''
    light.setAttribute('data-on', '')
  }, [at, rows])

  const go = (i: number, scroll = false) => {
    setAt(i)
    onTry(rows[i] ? rows[i].to : null)
    if (scroll) document.getElementById(`${id}-${i}`)?.scrollIntoView({ block: 'nearest' })
  }
  const loose = rows.filter((r) => !r.token).length
  const heading = (i: number) => (searching ? null : i === loose && own ? 'This project' : i === loose + own ? 'Tailwind' : null)

  return (
    <div
      ref={box} inert={!here}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose()
        else if (e.key === 'ArrowDown') go(Math.min(rows.length - 1, at < 0 ? Math.max(0, rows.findIndex((r) => r.to === setting) + 1) : at + 1), true)
        else if (e.key === 'ArrowUp') go(Math.max(0, at < 0 ? rows.findIndex((r) => r.to === setting) - 1 : at - 1), true)
        else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          const row = rows[at] ?? (query && rows.length ? rows[0] : undefined)
          if (row) onPick(row.to)
        } else return e.stopPropagation()
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      <input
        value={query} placeholder={group === 'color' ? 'Search, or type #hex' : sized ? 'Search, or type a size' : 'Search'}
        role="combobox" aria-expanded aria-controls={id} aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined} aria-label="Search tokens" autoComplete="off" spellCheck={false}
        onChange={(e) => { setQuery(e.target.value); setAt(-1); onTry(null) }}
      />
      <div className="bd-list" id={id} role="listbox" aria-label={value.label} onPointerLeave={() => go(-1)}>
        <div ref={glide} className="bd-light" />
        {rows.map((row, i) => {
          const chosen = row.to === setting
          const same = !chosen && sized && typeof setting === 'number' && row.token?.px === size
          return (
            <div key={row.key} role="presentation">
              {heading(i) && <h3>{heading(i)}</h3>}
              <div
                id={`${id}-${i}`} role="option" aria-selected={chosen} className="bd-row"
                onPointerMove={() => i !== at && go(i)} onClick={() => onPick(row.to)}
              >
                <Look group={group} row={row} />
                <span>{row.name}</span>
                <small>{same ? `${row.note}, same as now` : row.note}</small>
                {chosen && <Icon name="check" />}
              </div>
            </div>
          )
        })}
        {!rows.length && <p>No token called “{query.trim()}”</p>}
      </div>
      {folded > 0 && <button type="button" onClick={() => setAll(true)}>Show Tailwind’s {folded} {group === 'color' ? 'colours' : 'tokens'}</button>}
      {sized && typeof setting === 'string' && <button type="button" onClick={() => onPick(size)}>Keep {size >= 9999 ? 'this size' : `${size}px`}, without the token</button>}
    </div>
  )
}

function Look({ group, row }: { group: Group; row: Row }) {
  const px = row.token?.px ?? 0
  if (group === 'color') return <i className="bd-swatch" style={{ background: row.swatch ?? row.token?.value }} />
  if (group === 'shadow') return <i className="bd-swatch" style={{ boxShadow: row.token?.value }} />
  if (!row.token) return <i aria-hidden className="bd-look" />
  if (group === 'radius') return <i aria-hidden className="bd-look"><b className="bd-round" style={{ borderTopLeftRadius: Math.min(px, 16) }} /></i>
  if (group === 'text') return <i aria-hidden className="bd-look" style={{ fontSize: Math.min(px, 20) }}>Ag</i>
  return <i aria-hidden className="bd-look"><b className="bd-width" style={{ width: Math.min(px, 28) }} /></i>
}
