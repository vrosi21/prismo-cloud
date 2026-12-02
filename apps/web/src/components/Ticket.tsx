import { useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { hhmm, minutesOf, short, type Occurrence } from '../lib/days'
import { openItemAs, titleOf, useItemChanges } from '../lib/items'
import { plainExcerpt } from '../lib/minimd'
import { openAt } from '../lib/repeats'
import { useLookOf } from '../lib/types'
import { FacetChip } from './FacetChip'
import { ItemProgress } from './Progress'

// A ticket: one appearance of a task or event, as a card. The same card in
// month cells, all-day rows, the hours of a day, the agenda and the day
// popover; only how much it shows changes (variant). Its type decides its
// colour and how it is drawn (data-style: bar, fill, outline, underline,
// dot; theme.css "Tickets"). A press on it opens it; it is moved only by
// its grip, so a finger on the card scrolls the calendar.

export type TicketVariant = 'chip' | 'block' | 'row'

/** Open an appearance: the item, at this day of its repeat. */
export function openTicket(o: Occurrence, mode: 'view' | 'edit' = 'view') {
  openAt.set({ id: o.item.id, orig: o.orig })
  openItemAs(o.item.id, mode)
}

// A click right after a drag is the end of the drag, not a press.
let draggedAt = 0
export const markDragged = () => {
  draggedAt = Date.now()
}
const justDragged = () => Date.now() - draggedAt < 350

export const ticketColor = (c: number | null): CSSProperties => ({ '--tc': c ? `var(--c${c})` : 'var(--accent)' }) as CSSProperties

/** The 6-dot handle a ticket is dragged by. */
export function Grip({ onPointerDown, label }: { onPointerDown: (e: ReactPointerEvent) => void; label: string }) {
  return (
    <span className="ticket-grip" onPointerDown={onPointerDown} onClick={(e) => e.stopPropagation()} title={`drag to move ${label}`} aria-hidden>
      <svg viewBox="0 0 3 5" width="6" height="10" shapeRendering="crispEdges">
        <path fill="currentColor" d="M0 0h1v1H0zM2 0h1v1H2zM0 2h1v1H0zM2 2h1v1H2zM0 4h1v1H0zM2 4h1v1H2z" />
      </svg>
    </span>
  )
}

/** Whether this appearance can be ticked off: tasks and events can. */
export const tickable = (o: Occurrence) => o.item.kind === 'task' || o.item.kind === 'event'

/**
 * Tick an appearance off, or back on. A task or a one-off event: its
 * status. One day of a repeating event: that day only (its exception).
 */
export function useTick() {
  const { update } = useItemChanges()
  return (o: Occurrence, done: boolean) => {
    const it = o.item
    if (it.kind === 'event' && it.repeat) {
      // The whole set of the series' exceptions, with this day's changed.
      const ex = { ...(it.exceptions ?? {}) }
      const x = { ...(ex[o.orig] ?? {}) }
      if (done) x.done = true
      else delete x.done
      ex[o.orig] = x
      update.mutate({ id: it.id, change: { exceptions: ex } })
    } else update.mutate({ id: it.id, change: { status: done ? 'done' : 'todo' } })
  }
}

/** A tick box of its own: small, in the ticket's colour. */
export function TicketCheck({ o, title, done }: { o: Occurrence; title: string; done: boolean }) {
  const tick = useTick()
  return (
    <input
      type="checkbox"
      className="ticket-check"
      checked={done}
      aria-label={`done: ${title}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => tick(o, e.target.checked)}
    />
  )
}

/** "17:00–18:30", "23:00", "all day", "until fri 4 dec". */
export function whenOf(o: Occurrence): string {
  const it = o.item
  if (it.time) return it.minutes ? `${it.time}–${hhmm(minutesOf(it.time) + it.minutes)}` : it.time
  return o.date !== o.end ? `until ${short(o.end)}` : 'all day'
}

interface Props {
  o: Occurrence
  variant: TicketVariant
  /** Starts a drag from the grip; no grip without it. */
  onGrip?: (e: ReactPointerEvent) => void
  onMenu?: (e: ReactMouseEvent, o: Occurrence) => void
  /** A chip's time before its title. */
  showTime?: boolean
  /** No tick box (a phone's month cell is too narrow for one). */
  bare?: boolean
  style?: CSSProperties
  children?: ReactNode
}

export function Ticket({ o, variant, onGrip, onMenu, showTime = true, bare = false, style, children }: Props) {
  const lookOf = useLookOf()
  const it = o.item
  const look = lookOf(it)
  const title = titleOf(it)
  const done = it.status === 'done'
  const desc = variant === 'chip' ? '' : plainExcerpt(it.excerpt ?? '', 160)
  const course = (it.tags ?? []).find((t) => t.startsWith('course:')) ?? null
  const box = useRef<HTMLDivElement>(null)
  const [clipped, setClipped] = useState<false | 'shadow' | 'more'>(false)

  // A block too short for its text says so: a shadow and "more".
  useLayoutEffect(() => {
    const el = box.current
    if (!el || variant !== 'block') return
    // Cut off: the shadow always; "more" only where it fits without covering the title.
    const check = () => setClipped(el.scrollHeight > el.clientHeight + 2 ? (el.clientHeight >= 44 ? 'more' : 'shadow') : false)
    check()
    const seen = new ResizeObserver(check)
    seen.observe(el)
    return () => seen.disconnect()
  }, [variant, title, desc])

  return (
    <div
      ref={box}
      className={`ticket ticket-${variant}`}
      data-style={look.style}
      data-kind={it.kind}
      data-done={done || undefined}
      data-clipped={clipped || undefined}
      style={{ ...ticketColor(look.color), ...style }}
      title={`${title} · ${whenOf(o)}${look.type ? ` · ${look.type.name}` : ''}${look.calendar ? ` · ${look.calendar.name}` : ''}`}
      onClick={() => !justDragged() && openTicket(o)}
      onContextMenu={onMenu && ((e) => onMenu(e, o))}
    >
      <div className="ticket-line">
        {onGrip && <Grip onPointerDown={onGrip} label={title} />}
        {tickable(o) && !bare && <TicketCheck o={o} title={title} done={done} />}
        <span className="ticket-dot" aria-hidden />
        {variant === 'chip' && showTime && it.time && <span className="ticket-time">{it.time}</span>}
        <span className="ticket-title">{title}</span>
        {variant === 'chip' && course && <FacetChip tag={course} calendar={look.calendar?.tag ?? null} />}
        {variant === 'chip' && !course && look.calendar && (
          <span className="ticket-cal" style={look.calendar.color ? ({ '--cc': `var(--c${look.calendar.color})` } as CSSProperties) : undefined}>
            {look.calendar.tag}
          </span>
        )}
      </div>
      {variant !== 'chip' && (
        <div className="ticket-meta">
          <span className="ticket-time">{whenOf(o)}</span>
          {course && <FacetChip tag={course} calendar={look.calendar?.tag ?? null} />}
          {look.type && <span>{look.type.name}</span>}
          {look.calendar && (
            <span className="ticket-cal" style={look.calendar.color ? ({ '--cc': `var(--c${look.calendar.color})` } as CSSProperties) : undefined}>
              {look.calendar.name}
            </span>
          )}
        </div>
      )}
      {desc && <p className="ticket-desc">{desc}</p>}
      <ItemProgress it={it} label={variant !== 'chip'} />
      {clipped === 'more' && (
        <button
          type="button"
          className="ticket-more"
          onClick={(e) => {
            e.stopPropagation()
            openTicket(o)
          }}
        >
          more
        </button>
      )}
      {children}
    </div>
  )
}
