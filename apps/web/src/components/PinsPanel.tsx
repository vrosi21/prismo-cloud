import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import type { Item } from '../api'
import { NONE, topsOf } from '../lib/categories'
import { useGroupOf } from '../lib/calendars'
import { hhmm, nextOf, relDay, short } from '../lib/days'
import { openItemAs, openOnLookout, titleOf, useItemChanges, useItems } from '../lib/items'
import { useNarrow } from '../lib/narrow'
import { boardOf, pinOf } from '../lib/pins'
import { HOUR } from './CalendarViews'
import { FacetChip } from './FacetChip'
import { Grip } from './Ticket'
import { KindIcon } from './sprites'

// The pins, beside the calendar: what is pinned, by pinboard and course,
// to drag onto a day or an hour. Letting go asks when: a time (and how
// long) or all day. Something with no day yet gets that day; something that
// has one (a deadline, a notebook) gets time planned for it instead: an
// event of its own, linked to it, so the deadline stays where it is.

interface Drop {
  it: Item
  day: string
  time: string | null
  x: number
  y: number
}

const KEY = 'prismo.cal.pins'
function load() {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as { board?: string; course?: string }
  } catch {
    return {}
  }
}

/** Where a drop at (x, y) lands: a day, and an hour if it was over the hours. */
function landing(x: number, y: number): { day: string; time: string | null } | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null
  const cell = el?.closest('[data-day]') as HTMLElement | null
  if (!cell?.dataset.day) return null
  if (cell.classList.contains('tg-col')) {
    const top = cell.getBoundingClientRect().top
    const minute = Math.max(0, Math.min(1440 - 15, Math.floor((((y - top) / HOUR) * 60) / 15) * 15))
    return { day: cell.dataset.day, time: hhmm(minute) }
  }
  return { day: cell.dataset.day, time: null }
}

export function PinsPanel({ onClose }: { onClose: () => void }) {
  const narrow = useNarrow()
  const { data: all = [] } = useItems({})
  const groupOf = useGroupOf(all)
  const [filter, setFilter] = useState(load)
  const setF = (change: { board?: string; course?: string }) => {
    const next = { ...filter, ...change }
    setFilter(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* not remembered */
    }
  }

  const pinned = useMemo(
    () =>
      all
        .filter((it) => pinOf(it) && it.status !== 'done')
        .map((it) => {
          const cat = topsOf(it)[0]
          return { it, board: boardOf(cat === NONE ? '' : cat, cat === NONE ? '' : groupOf(cat)), course: (it.tags ?? []).find((t) => t.startsWith('course:')) ?? null }
        }),
    [all, groupOf],
  )
  const boards = useMemo(() => [...new Set(pinned.map((p) => p.board))].sort(), [pinned])
  const inBoard = pinned.filter((p) => !filter.board || p.board === filter.board)
  const courses = useMemo(() => [...new Set(inBoard.map((p) => p.course).filter((c): c is string => Boolean(c)))].sort(), [inBoard])
  const shown = inBoard.filter((p) => !filter.course || p.course === filter.course)
  const sections = useMemo(() => {
    const m = new Map<string, typeof shown>()
    for (const p of shown) m.set(pinOf(p.it)!, [...(m.get(pinOf(p.it)!) ?? []), p])
    return [...m].sort(([a], [b]) => a.localeCompare(b))
  }, [shown])

  // Dragging a pin: a ghost follows the pointer; letting go over the
  // calendar asks when.
  const [drag, setDrag] = useState<{ it: Item; x: number; y: number } | null>(null)
  const [drop, setDrop] = useState<Drop | null>(null)
  const live = useRef(drag)
  live.current = drag
  useEffect(() => {
    if (!drag) return
    const move = (e: PointerEvent) => setDrag((d) => (d ? { ...d, x: e.clientX, y: e.clientY } : d))
    const up = (e: PointerEvent) => {
      const d = live.current
      setDrag(null)
      if (!d) return
      const at = landing(e.clientX, e.clientY)
      if (at) setDrop({ it: d.it, ...at, x: e.clientX, y: e.clientY })
    }
    const cancel = () => setDrag(null)
    const noScroll = (e: TouchEvent) => e.cancelable && e.preventDefault()
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up, { once: true })
    window.addEventListener('pointercancel', cancel, { once: true })
    window.addEventListener('touchmove', noScroll, { passive: false })
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('touchmove', noScroll)
    }
  }, [drag !== null]) // eslint-disable-line react-hooks/exhaustive-deps
  const startDrag = (it: Item) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    setDrag({ it, x: e.clientX, y: e.clientY })
  }

  return (
    <>
      <aside className={`time-pins panel px ${narrow ? 'sheet open' : ''}`} aria-label="pins">
        <div className="flex items-center gap-2">
          <h3 className="section-title uppercase !p-0">pins</h3>
          <span className="flex-1" />
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="close the pins">
            x
          </button>
        </div>
        <p className="dim text-[length:calc(15px*var(--ft))]">&gt; drag one by its grip onto a day or an hour.</p>
        <select className="field" aria-label="pinboard" value={filter.board ?? ''} onChange={(e) => setF({ board: e.target.value || undefined, course: undefined })}>
          <option value="">all pinboards</option>
          {boards.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>
        {courses.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="course">
            <button type="button" className="chip" aria-pressed={!filter.course} onClick={() => setF({ course: undefined })}>
              all
            </button>
            {courses.map((c) => (
              <button key={c} type="button" className="pins-course" aria-pressed={filter.course === c} onClick={() => setF({ course: filter.course === c ? undefined : c })}>
                <FacetChip tag={c} calendar="dsai" />
              </button>
            ))}
          </div>
        )}
        <div className="time-pins-list">
          {sections.length === 0 && <p className="dim">&gt; nothing pinned here. "pin" on a ticket or notebook puts it here.</p>}
          {sections.map(([section, list]) => (
            <section key={section} className="flex flex-col gap-1">
              <span className="label !m-0">{section}</span>
              {list.map(({ it, course }) => {
                const next = nextOf(it)
                return (
                  <div key={it.id} className="pin-card" data-dragging={drag?.it.id === it.id || undefined}>
                    <Grip onPointerDown={startDrag(it)} label={titleOf(it)} />
                    <KindIcon kind={it.kind} />
                    <button
                      type="button"
                      className="pin-card-title"
                      onClick={() => (it.kind === 'notebook' || it.kind === 'board' ? openOnLookout(it.id) : openItemAs(it.id))}
                    >
                      {titleOf(it)}
                    </button>
                    {course && <FacetChip tag={course} calendar={topsOf(it)[0] || null} />}
                    {next && <span className="dim text-[length:calc(14px*var(--ft))]">{relDay(next.date)}</span>}
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      </aside>
      {drag && (
        <div className="pin-ghost panel px-raised" style={{ left: drag.x + 8, top: drag.y + 8 } as CSSProperties} aria-hidden>
          {titleOf(drag.it)}
        </div>
      )}
      {drop && <DropPrompt drop={drop} onClose={() => setDrop(null)} />}
    </>
  )
}

/** Let go on the calendar: when, exactly? A time and a length, or all day. */
function DropPrompt({ drop, onClose }: { drop: Drop; onClose: () => void }) {
  const { update, create } = useItemChanges()
  const it = drop.it
  const [allDay, setAllDay] = useState(drop.time === null)
  const [time, setTime] = useState(drop.time ?? '09:00')
  const [minutes, setMinutes] = useState(60)
  const box = useRef<HTMLFormElement>(null)
  const [at, setAt] = useState({ left: drop.x, top: drop.y })
  useEffect(() => {
    const r = box.current?.getBoundingClientRect()
    if (r) setAt({ left: Math.max(8, Math.min(drop.x, window.innerWidth - r.width - 8)), top: Math.max(8, Math.min(drop.y, window.innerHeight - r.height - 8)) })
  }, [drop])
  // Something with a day (a deadline) or a notebook keeps its place: time
  // is planned for it beside it. Something with no day yet goes there.
  const moves = (it.kind === 'task' || it.kind === 'event') && !it.date && !it.repeat
  const when = { date: drop.day, time: allDay ? null : time, minutes: allDay ? null : minutes }
  const plan = () =>
    create.mutate(
      { item: { kind: 'event', title: `work on: ${titleOf(it)}`, ...when, collection_id: it.collection_id, tags: (it.tags ?? []).filter((t) => !t.startsWith('pin:') && !t.startsWith('type:')) }, linkFrom: it.id },
      { onSuccess: onClose },
    )
  const put = () => update.mutate({ id: it.id, change: when }, { onSuccess: onClose })
  return (
    <>
      <div className="pop-scrim" onClick={onClose} aria-hidden />
      <form
        ref={box}
        className="drop-prompt panel px-raised"
        style={at}
        role="dialog"
        aria-label={`plan ${titleOf(it)}`}
        onSubmit={(e) => {
          e.preventDefault()
          if (moves) put()
          else plan()
        }}
      >
        <b className="font-normal">{titleOf(it)}</b>
        <span className="dim">{short(drop.day)}</span>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="chip" aria-pressed={allDay} onClick={() => setAllDay(true)}>
            all day
          </button>
          <button type="button" className="chip" aria-pressed={!allDay} onClick={() => setAllDay(false)}>
            at a time
          </button>
        </div>
        {!allDay && (
          <div className="flex flex-wrap items-center gap-2">
            <input type="time" className="field !w-auto" value={time} onChange={(e) => e.target.value && setTime(e.target.value)} aria-label="time" autoFocus />
            <select className="field !w-auto" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} aria-label="how long">
              {[30, 60, 90, 120, 180, 240].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : `${m / 60} h`}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {moves ? (
            <button type="submit" className="btn btn-sm btn-accent">
              put it here
            </button>
          ) : (
            <>
              <button type="submit" className="btn btn-sm btn-accent" title="an event of its own, linked to it; it stays where it is">
                plan time for it
              </button>
              {(it.kind === 'task' || it.kind === 'event') && !it.repeat && (
                <button type="button" className="btn btn-sm" onClick={put} title={it.date ? `it is on ${short(it.date)} now` : ''}>
                  move it here
                </button>
              )}
            </>
          )}
          <button type="button" className="btn btn-sm" onClick={onClose}>
            cancel
          </button>
        </div>
      </form>
    </>
  )
}
