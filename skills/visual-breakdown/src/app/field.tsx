import { useRef, useState } from 'react'
import { round, type Value } from '../manifest'
import { Icon } from './icons'

const TRAVEL = 5 // pixels to drag for one step

type Common = {
  value: Value; changed: boolean; picking: boolean; off: boolean
  /** The field that is pointed at or in use, or null when no longer. */
  onLook: (field: HTMLElement | null) => void
  onPicker: (field: HTMLElement) => void
}

/** One size or number: drag it sideways, type in it, or use the arrow keys. A size can also come from a token. */
export function Field({ value, now, changed, token, picking, off, onChange, onHold, onLook, onPicker }: Common & {
  now: number
  /** The name of the token it comes from. Undefined when it has none, null when it can't have one. */
  token: string | undefined | null
  onChange: (n: number) => void
  onHold: (held: boolean) => void
}) {
  const field = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [text, setText] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null)
  const step = value.step ?? 1
  const min = value.min ?? 0
  const max = value.max ?? 1000
  const fit = (n: number) => round(Math.min(max, Math.max(min, n)))
  const shown = text ?? (now >= 9999 ? 'Full' : String(now))
  const set = (n: number) => {
    if (fit(n) !== now) onChange(fit(n))
  }
  const stop = () => {
    drag.current = null
    setDragging(false)
    onHold(false)
  }
  const inUse = () => drag.current || document.activeElement === input.current

  return (
    <div
      ref={field} className="bd-field" data-kind={value.kind} data-picking={picking || undefined} data-dragging={dragging || undefined} data-off={off || undefined}
      onPointerEnter={(e) => onLook(e.currentTarget)}
      onPointerLeave={() => !inUse() && onLook(null)}
      onPointerDown={(e) => {
        if (off || e.button !== 0 || (e.target as Element).closest('.bd-token') || (document.activeElement === input.current && e.target === input.current)) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, from: fit(now), moved: false }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const dx = e.clientX - d.x
        if (!d.moved && Math.abs(dx) < 3) return
        if (!d.moved) {
          d.moved = true
          setDragging(true)
          onHold(true)
        }
        setText(null)
        set(d.from + Math.round(dx / TRAVEL) * step)
      }}
      onPointerUp={(e) => {
        const d = drag.current
        stop()
        if (d && !d.moved) {
          input.current?.focus()
          input.current?.select()
        } else if (!e.currentTarget.contains(document.elementFromPoint(e.clientX, e.clientY)) && !inUse()) onLook(null)
      }}
      onPointerCancel={stop}
    >
      <span className="bd-chip"><Icon name={value.kind} /></span>
      <input
        ref={input} className="bd-number" value={shown} disabled={off} inputMode="decimal" autoComplete="off" spellCheck={false}
        role="spinbutton" aria-label={value.label} aria-valuenow={now} aria-valuemin={min} aria-valuemax={max} data-changed={changed || undefined}
        // room for the longest number, so nothing moves under the pointer while it changes
        style={{ width: `${Math.max(2, String(max).length, token === null ? 0 : 2.4) + 0.4}ch` }}
        onFocus={() => onLook(field.current)}
        onBlur={() => { setText(null); if (!field.current?.matches(':hover')) onLook(null) }}
        onChange={(e) => {
          setText(e.target.value)
          const n = Number(e.target.value.replace(',', '.'))
          if (e.target.value.trim() && Number.isFinite(n) && n >= min && n <= max) set(n)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            setText(null)
            set(now + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1))
          } else if (e.key === 'Enter' || e.key === 'Escape') {
            e.stopPropagation()
            e.currentTarget.blur()
          }
        }}
      />
      {token !== null && (
        <button
          type="button" className="bd-token" data-set={token !== undefined || undefined} aria-haspopup="dialog" aria-expanded={picking} disabled={off}
          aria-label={token === undefined ? `${value.label}: choose a token` : `${value.label}: token ${token}, choose another`}
          onClick={() => onPicker(field.current!)}
        ><span key={token ?? ''} className="bd-fresh">{token ?? <Icon name="token" />}</span></button>
      )}
    </div>
  )
}

/** A colour or a shadow: it is always chosen from the list. */
export function Choice({ value, name, look, changed, picking, off, onLook, onPicker, children }: Common & { name: string; look: React.CSSProperties; children: React.ReactNode }) {
  return (
    <button
      type="button" className="bd-field bd-choice" data-kind={value.kind} data-picking={picking || undefined} data-off={off || undefined} disabled={off}
      aria-haspopup="dialog" aria-expanded={picking} aria-label={`${value.label}: ${name}`}
      onPointerEnter={(e) => onLook(e.currentTarget)} onPointerLeave={() => onLook(null)}
      onFocus={(e) => e.currentTarget.matches(':focus-visible') && onLook(e.currentTarget)} onBlur={() => onLook(null)}
      onClick={(e) => onPicker(e.currentTarget)}
    >
      <span className="bd-chip"><Icon name={value.kind} /></span>
      <i className="bd-swatch" style={look} />
      <span data-changed={changed || undefined}>{children}</span>
    </button>
  )
}
