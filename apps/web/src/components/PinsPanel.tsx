import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import type { Item } from '../api'
import { NONE, topsOf } from '../lib/categories'
import { useGroupOf } from '../lib/calendars'
import { hhmm, nextOf, relDay, short, type Occurrence } from '../lib/days'
import { openItemAs, openOnLookout, titleOf, useItemChanges, useItems } from '../lib/items'
import { useNarrow } from '../lib/narrow'
import { boardOf, pinOf } from '../lib/pins'
import { typeOf, useTypes } from '../lib/types'
import { HOUR } from './CalendarViews'
import { FacetChip } from './FacetChip'
import { Grip } from './Ticket'
import { KindIcon } from './sprites'

// The pins, beside the calendar: what is pinned, to drag onto a day or an
// hour. Letting go asks when: a time (and how long) or all day. Something
// with no day yet gets that day; something that has one (a deadline, a
// notebook) gets time planned for it instead: an event of its own, linked
// to it, so the deadline stays where it is.
//
// By default only the pins with no day yet show: the ones with a day are on
// the calendar already. "all" shows them too. The pins can be filtered (a
// pinboard, a tag), sorted (by date first) and grouped (by section first);
// the sort works inside each group. All of it is remembered on this device.

interface Drop {
  it: Item
  day: string
  time: string | null
  x: number
  y: number
}

type Sort = 'date' | 'title' | 'type' | 'newest'
type Group = 'section' | 'course' | 'type' | 'board' | 'none'
interface Prefs {
  board?: string
  tag?: string
  dated?: boolean
  sort?: Sort
  group?: Group
  tools?: boolean
}

const SORTS: { id: Sort; label: string; title: string }[] = [
  { id: 'date', label: 'date', title: 'the soonest day first; with no day, the longest waiting first' },
  { id: 'title', label: 'a-z', title: 'by title' },
  { id: 'type', label: 'type', title: 'by type (lab call, test...), then by date' },
  { id: 'newest', label: 'newest', title: 'the newest first' },
]
const GROUPS: { id: Group; label: string }[] = [
  { id: 'section', label: 'section' },
  { id: 'course', label: 'course' },
  { id: 'type', label: 'type' },
  { id: 'board', label: 'pinboard' },
  { id: 'none', label: 'none' },
]

const KEY = 'prismo.cal.pins'
function load(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Prefs & { course?: string }
    // It used to filter by course only ("course:rf"), now by any tag.
    if (p.course && !p.tag) p.tag = p.course
    delete p.course
    return p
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

interface Pin {
  it: Item
  board: string
  next: Occurrence | null
  /** "2026-12-03 17:00" to sort by, or null with no day. */
  when: string | null
  course: string | null
  type: string | null
}

const SHOWN_TAG = (t: string) => !t.startsWith('pin:') && !t.startsWith('gid:') && !t.startsWith('style:')
const byTitle = (a: Pin, b: Pin) => titleOf(a.it).localeCompare(titleOf(b.it), undefined, { numeric: true })
// Plain order, not localeCompare, for "2026-12-03 09:00" keys.
const plain = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
function byDate(a: Pin, b: Pin) {
  if (a.when && b.when) return plain(a.when, b.when) || byTitle(a, b)
  if (a.when || b.when) return a.when ? -1 : 1
  return plain(a.it.created_at, b.it.created_at) || byTitle(a, b)
}

export function PinsPanel({ onClose }: { onClose: () => void }) {
  const narrow = useNarrow()
  const { data: all = [] } = useItems({})
  const groupOf = useGroupOf(all)
  const types = useTypes()
  const [f, setFilter] = useState(load)
  const setF = (change: Prefs) => {
    const next = { ...f, ...change }
    setFilter(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* not remembered */
    }
  }
  const sort = f.sort ?? 'date'
  const group = f.group ?? 'section'
  // The tools stay out of the way on a phone until asked for.
  const tools = f.tools ?? !narrow
  const typeName = (key: string | null) => (key ? (types.get(key)?.name ?? key) : '')

  const pinned = useMemo(
    () =>
      all
        .filter((it) => pinOf(it) && it.status !== 'done')
        .map((it): Pin => {
          const cat = topsOf(it)[0]
          const next = nextOf(it)
          return {
            it,
            board: boardOf(cat === NONE ? '' : cat, cat === NONE ? '' : groupOf(cat)),
            next,
            when: next ? `${next.date} ${next.item.time ?? '99'}` : it.date ? `${it.date} ${it.time ?? '99'}` : null,
            course: (it.tags ?? []).find((t) => t.startsWith('course:')) ?? null,
            type: typeOf(it),
          }
        }),
    [all, groupOf],
  )
  const boards = useMemo(() => [...new Set(pinned.map((p) => p.board))].sort(), [pinned])
  const inBoard = pinned.filter((p) => !f.board || p.board === f.board)
  const tagged = inBoard.filter((p) => !f.tag || (p.it.tags ?? []).includes(f.tag))
  const undated = tagged.filter((p) => !p.it.date)
  const shown = f.dated ? tagged : undated
  const pool = f.dated ? inBoard : inBoard.filter((p) => !p.it.date)

  // The tags to filter by: those of the pins that could show, by kind
  // (course, type...), plain ones last. The one chosen stays on the list.
  const tagGroups = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const p of pool)
      for (const t of (p.it.tags ?? []).filter(SHOWN_TAG)) {
        const key = t.includes(':') ? t.slice(0, t.indexOf(':')) : ''
        m.set(key, (m.get(key) ?? new Set()).add(t))
      }
    if (f.tag) {
      const key = f.tag.includes(':') ? f.tag.slice(0, f.tag.indexOf(':')) : ''
      m.set(key, (m.get(key) ?? new Set()).add(f.tag))
    }
    return [...m].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))).map(([key, set]) => [key, [...set].sort()] as const)
  }, [pool, f.tag])
  const courses = useMemo(() => [...new Set(pool.map((p) => p.course).filter((c): c is string => Boolean(c)))].sort(), [pool])
  const tagLabel = (t: string) => (t.startsWith('type:') ? typeName(t.slice(5)) : t.includes(':') ? t.slice(t.indexOf(':') + 1) : t)

  const groups = useMemo(() => {
    const keyOf = (p: Pin): string =>
      group === 'section' ? (pinOf(p.it) ?? '') : group === 'course' ? (p.course?.slice(7) ?? '') : group === 'type' ? typeName(p.type) : group === 'board' ? p.board : ''
    const cmp =
      sort === 'title'
        ? byTitle
        : sort === 'newest'
          ? (a: Pin, b: Pin) => plain(b.it.created_at, a.it.created_at) || byTitle(a, b)
          : sort === 'type'
            ? (a: Pin, b: Pin) => (!a.type === !b.type ? typeName(a.type).localeCompare(typeName(b.type)) : a.type ? -1 : 1) || byDate(a, b)
            : byDate
    const m = new Map<string, Pin[]>()
    for (const p of shown) m.set(keyOf(p), [...(m.get(keyOf(p)) ?? []), p])
    // Groups by name, the one without (no course, no type) last.
    return [...m].sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b))).map(([key, list]) => [key, list.sort(cmp)] as const)
  }, [shown, group, sort, types]) // eslint-disable-line react-hooks/exhaustive-deps
  const none = { section: 'no section', course: 'no course', type: 'no type', board: 'other', none: '' }[group]
  const changed = Number(Boolean(f.board)) + Number(Boolean(f.tag)) + Number(sort !== 'date') + Number(group !== 'section')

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
        <div className="flex flex-wrap items-center gap-1">
          <div className="flex flex-wrap gap-1" role="group" aria-label="which pins">
            <button type="button" className="chip" aria-pressed={!f.dated} onClick={() => setF({ dated: false })} title="the pins with no day yet: the ones to plan">
              no day · {undated.length}
            </button>
            <button type="button" className="chip" aria-pressed={Boolean(f.dated)} onClick={() => setF({ dated: true })} title="every pin, the ones on the calendar too">
              all · {tagged.length}
            </button>
          </div>
          <span className="flex-1" />
          <button type="button" className="chip" aria-pressed={tools} aria-expanded={tools} onClick={() => setF({ tools: !tools })} title="sort, group and filter the pins">
            sort &amp; filter{changed ? ` · ${changed}` : ''}
          </button>
        </div>
        {tools && (
          <div className="pins-tools">
            <label className="pins-tool">
              <span className="label !m-0">pinboard</span>
              <select className="field" value={f.board ?? ''} onChange={(e) => setF({ board: e.target.value || undefined, tag: undefined })}>
                <option value="">all</option>
                {boards.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
            <label className="pins-tool">
              <span className="label !m-0">tag</span>
              <select className="field" value={f.tag ?? ''} onChange={(e) => setF({ tag: e.target.value || undefined })}>
                <option value="">any</option>
                {tagGroups.map(([key, tags]) => (
                  <optgroup key={key || 'tags'} label={key || 'tags'}>
                    {tags.map((t) => (
                      <option key={t} value={t}>
                        {tagLabel(t)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="pins-tool">
              <span className="label !m-0">sort</span>
              <select className="field" value={sort} onChange={(e) => setF({ sort: e.target.value as Sort })} title={SORTS.find((s) => s.id === sort)?.title}>
                {SORTS.map((s) => (
                  <option key={s.id} value={s.id} title={s.title}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="pins-tool">
              <span className="label !m-0">group</span>
              <select className="field" value={group} onChange={(e) => setF({ group: e.target.value as Group })}>
                {GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
            {changed > 0 && (
              <button type="button" className="link-btn dim justify-self-start" onClick={() => setF({ board: undefined, tag: undefined, sort: undefined, group: undefined })}>
                reset
              </button>
            )}
          </div>
        )}
        {courses.length > 0 && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="course">
            <button type="button" className="chip" aria-pressed={!f.tag} onClick={() => setF({ tag: undefined })}>
              all
            </button>
            {courses.map((c) => (
              <button key={c} type="button" className="pins-course" aria-pressed={f.tag === c} onClick={() => setF({ tag: f.tag === c ? undefined : c })}>
                <FacetChip tag={c} calendar="dsai" />
              </button>
            ))}
          </div>
        )}
        <div className="time-pins-list">
          {shown.length === 0 &&
            (!f.dated && tagged.length > 0 ? (
              <p className="dim">
                &gt; every pin here has a day, so it is on the calendar.{' '}
                <button type="button" className="link-btn" onClick={() => setF({ dated: true })}>
                  show the {tagged.length}
                </button>
              </p>
            ) : (
              <p className="dim">&gt; nothing pinned here. "pin" on a ticket or notebook puts it here.</p>
            ))}
          {groups.map(([key, list]) => (
            <section key={key || 'none'} className="flex flex-col gap-1">
              {group !== 'none' && <span className="label !m-0">{key || none}</span>}
              {list.map(({ it, course, next }) => (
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
                  {course && group !== 'course' && <FacetChip tag={course} calendar={topsOf(it)[0] || null} />}
                  {next && <span className="dim text-[length:calc(14px*var(--ft))]">{relDay(next.date)}</span>}
                </div>
              ))}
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
