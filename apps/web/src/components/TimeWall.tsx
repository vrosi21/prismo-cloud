import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type TouchEvent as ReactTouchEvent } from 'react'
import type { CalendarGroup, Item } from '../api'
import { addDays, DAYS, iso, monthGrid, MONTHS, occurrences, parse, plusDays, short, today, weekday } from '../lib/days'
import { categories, hidden, NONE, setHidden, shown } from '../lib/categories'
import { ALL, DEFAULT_TAG_COLORS, GROUPS, nameOf, useCalendars, useGroupOf, useSaveCalendar } from '../lib/calendars'
import { COLORS, openItem, titleOf, useItemChanges, useItems } from '../lib/items'
import { facing, WALLS } from '../lib/room'
import { typing } from '../lib/spatial'
import { useStore } from '../lib/store'
import { Agenda, MonthGrid, QuickCreate, TimeGrid, type Draft } from './CalendarViews'
import { useNarrow, isNarrow } from '../lib/narrow'
import { MoveChoice } from './Appearance'
import { useItemEntries } from './Menus'
import { openMenu } from '../lib/menu'
import { KeyCap } from './KeyCap'
import { GoogleImport } from './GoogleImport'
import { ReminderChips } from './Reminders'
import { TypesSheet } from './TypesSheet'
import { PinsPanel } from './PinsPanel'

// The time wall: a calendar the way Google's works, and a task list beside
// it. Everything on it is an item (see lib/items): an event has a day, a
// task can be ticked off and may or may not have a day. Views: one day,
// three days, a week, a month, several months side by side, the days ahead
// as a list (agenda), and the tasks on their own (tasks). On a phone: agenda,
// tasks, day, 3 days and month; the side panel becomes a "filters" sheet.

type View = 'agenda' | 'tasks' | 'day' | '3day' | 'week' | 'month' | 'months'
type Layout = '1x2' | '1x3' | '2x2'

const VIEWS: { id: View; label: string; key: string }[] = [
  { id: 'agenda', label: 'agenda', key: 'a' },
  { id: 'tasks', label: 'tasks', key: 'l' },
  { id: 'day', label: 'day', key: 'd' },
  { id: '3day', label: '3 days', key: 'x' },
  { id: 'week', label: 'week', key: 'w' },
  { id: 'month', label: 'month', key: 'm' },
  { id: 'months', label: 'months', key: 'g' },
]
// Too wide for a phone, and what shows instead there.
const ON_PHONE: Partial<Record<View, View>> = { week: '3day', months: 'month' }
// How far the tasks view looks back (late) and ahead (upcoming).
const TASK_REACH = 366
// Days the agenda shows at first, and adds each time the end is reached.
const AGENDA_STEP = 30

const LAYOUTS: { id: Layout; label: string; count: number; cols: number }[] = [
  { id: '1x2', label: '2 side by side', count: 2, cols: 2 },
  { id: '1x3', label: '3 side by side', count: 3, cols: 3 },
  { id: '2x2', label: '4 in a square', count: 4, cols: 2 },
]

function remembered<T extends string>(key: string, fallback: T, ok: readonly string[]): T {
  try {
    const v = localStorage.getItem(key)
    return v && ok.includes(v) ? (v as T) : fallback
  } catch {
    return fallback
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* not remembered */
  }
}

const monthStart = (day: string) => {
  const d = parse(day)
  return { year: d.getFullYear(), month: d.getMonth() }
}
const addMonths = (day: string, n: number) => {
  const d = parse(day)
  return iso(new Date(d.getFullYear(), d.getMonth() + n, 1))
}

export function TimeWall() {
  const narrow = useNarrow()
  const [chosen, setViewState] = useState<View>(() => remembered('prismo.cal.view', isNarrow() ? 'agenda' : 'week', VIEWS.map((v) => v.id)))
  const view = (narrow && ON_PHONE[chosen]) || chosen
  const [agendaDays, setAgendaDays] = useState(AGENDA_STEP)
  const [filters, setFilters] = useState(false)
  const [importing, setImporting] = useState(false)
  // The pins beside the calendar, to drag onto it: open or not is remembered.
  const [pinsOpen, setPinsOpenState] = useState(() => remembered<string>('prismo.cal.pinsopen', 'off', ['on', 'off']) === 'on')
  const setPinsOpen = (on: boolean) => {
    setPinsOpenState(on)
    remember('prismo.cal.pinsopen', on ? 'on' : 'off')
  }
  // The cut-out: days picked one by one (shift picks a run), then shown on
  // their own, side by side. Not remembered.
  const [picking, setPicking] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [cut, setCut] = useState<string[] | null>(null)
  const lastPick = useRef<string | null>(null)
  const MAX_CUT = 10
  const pressDay = (day: string, e: { shiftKey: boolean }) => {
    setPicked((now) => {
      const from = lastPick.current
      if (e.shiftKey && from) {
        const [a, b] = from < day ? [from, day] : [day, from]
        const run: string[] = []
        for (let d = a; d <= b && run.length < 62; d = plusDays(d, 1)) run.push(d)
        return [...new Set([...now, ...run])].sort()
      }
      return now.includes(day) ? now.filter((d) => d !== day) : [...now, day].sort()
    })
    lastPick.current = day
  }
  const stopPicking = () => {
    setPicking(false)
    setPicked([])
    lastPick.current = null
  }
  const [layout, setLayoutState] = useState<Layout>(() => remembered('prismo.cal.layout', '2x2', LAYOUTS.map((l) => l.id)))
  const [anchor, setAnchor] = useState(today)
  const [draft, setDraft] = useState<Draft | null>(null)
  const setView = (v: View) => {
    setViewState(v)
    remember('prismo.cal.view', v)
  }
  const setLayout = (l: Layout) => {
    setLayoutState(l)
    remember('prismo.cal.layout', l)
  }
  const lay = LAYOUTS.find((l) => l.id === layout)!

  // The days on screen, and the first and last day to ask the server for.
  const { days, from, to, title } = useMemo(() => {
    if (cut) return { days: cut, from: cut[0], to: cut[cut.length - 1], title: `${cut.length} days cut out` }
    const a = parse(anchor)
    if (view === 'agenda') {
      const end = plusDays(anchor, agendaDays - 1)
      return { days: [] as string[], from: anchor, to: end, title: anchor === today() ? 'from today' : `from ${short(anchor)}` }
    }
    if (view === 'tasks') {
      const t = today()
      return { days: [] as string[], from: plusDays(t, -TASK_REACH), to: plusDays(t, TASK_REACH), title: 'tasks' }
    }
    if (view === 'month' || view === 'months') {
      const count = view === 'month' ? 1 : lay.count
      const grids = Array.from({ length: count }, (_, i) => monthGrid(a.getFullYear(), a.getMonth() + i))
      const first = new Date(a.getFullYear(), a.getMonth(), 1)
      const last = new Date(a.getFullYear(), a.getMonth() + count - 1, 1)
      const name = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
      return {
        days: [] as string[],
        from: iso(grids[0][0]),
        to: iso(grids[count - 1][41]),
        title: count === 1 ? name(first) : `${MONTHS[first.getMonth()].slice(0, 3)} - ${name(last)}`,
      }
    }
    const n = view === 'day' ? 1 : view === '3day' ? 3 : 7
    const start = view === 'week' ? addDays(a, -weekday(a)) : a
    const list = Array.from({ length: n }, (_, i) => iso(addDays(start, i)))
    const s = parse(list[0])
    const e = parse(list[n - 1])
    const t =
      n === 1
        ? `${DAYS[weekday(s)]} ${s.getDate()} ${MONTHS[s.getMonth()]}`
        : s.getMonth() === e.getMonth()
          ? `${s.getDate()} - ${e.getDate()} ${MONTHS[s.getMonth()]} ${s.getFullYear()}`
          : `${s.getDate()} ${MONTHS[s.getMonth()].slice(0, 3)} - ${e.getDate()} ${MONTHS[e.getMonth()].slice(0, 3)} ${e.getFullYear()}`
    return { days: list, from: list[0], to: list[n - 1], title: t }
  }, [anchor, view, lay.count, agendaDays, cut])

  const { data: all = [], isError } = useItems({ from, to, someday: true })
  // What the category filter lets through.
  const off = useStore(hidden)
  const groupOf = useGroupOf(all)
  const items = useMemo(() => all.filter((it) => shown(it, off, groupOf)), [all, off, groupOf])
  const occ = useMemo(() => occurrences(items, from, to), [items, from, to])

  const moreDays = useCallback(() => setAgendaDays((n) => Math.min(n + AGENDA_STEP, 400)), [])
  useEffect(() => setAgendaDays(AGENDA_STEP), [anchor])

  const step = (dir: 1 | -1) => {
    if (view === 'agenda') setAnchor(plusDays(anchor, dir * 7))
    else if (view === 'tasks') return
    else if (view === 'month') setAnchor(addMonths(anchor, dir))
    else if (view === 'months') setAnchor(addMonths(anchor, dir * lay.count))
    else setAnchor(plusDays(anchor, dir * (view === 'day' ? 1 : view === '3day' ? 3 : 7)))
  }
  const openDay = (day: string) => {
    setAnchor(day)
    setView('day')
  }

  // A sideways swipe on day, 3 days or month goes back or forward. Not when
  // it started on a chip: that may be a chip being moved.
  const swipe = useRef<{ x: number; y: number } | null>(null)
  const swipeStart = (e: ReactTouchEvent) => {
    const t = e.touches[0]
    swipe.current = e.touches.length === 1 && !(e.target as HTMLElement).closest('.cal-chip, .tg-block') ? { x: t.clientX, y: t.clientY } : null
  }
  const swipeEnd = (e: ReactTouchEvent) => {
    const s = swipe.current
    swipe.current = null
    const t = e.changedTouches[0]
    if (!s || !t || !['day', '3day', 'month'].includes(view)) return
    const dx = t.clientX - s.x
    const dy = t.clientY - s.y
    if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) step(dx < 0 ? 1 : -1)
  }
  const newHere = (x: number, y: number) =>
    setDraft({ date: days.includes(today()) || view.startsWith('month') || view === 'agenda' || view === 'tasks' ? today() : anchor, time: null, minutes: null, x, y })

  // Keys, as in Google Calendar: d x w m g pick a view, t is today, j/k or
  // n/p step, c makes something new. Only while this wall is faced.
  const wall = useStore(facing).wall
  const here = WALLS[wall]?.id === 'time'
  useEffect(() => {
    if (!here) return
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || typing(document.activeElement) || document.querySelector('[role=dialog]')) return
      const v = VIEWS.find((x) => x.key === e.key)
      if (v) setView(v.id)
      else if (e.key === 't') setAnchor(today())
      else if (e.key === 'j' || e.key === 'n') step(1)
      else if (e.key === 'k' || e.key === 'p') step(-1)
      else if (e.key === 'c') newHere(window.innerWidth / 2 - 150, 120)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <section className="time-wall" aria-label="time wall: calendar and tasks">
      {narrow && filters && <div className="sheet-scrim" onClick={() => setFilters(false)} aria-hidden />}
      <aside className={`time-side panel px ${narrow ? `sheet ${filters ? 'open' : ''}` : ''}`} aria-label="filters">
        {narrow && (
          <div className="flex items-center justify-between">
            <h3 className="section-title uppercase !p-0">jump and filter</h3>
            <button type="button" className="btn btn-sm" onClick={() => setFilters(false)} aria-label="close">
              x
            </button>
          </div>
        )}
        <MiniMonth
          anchor={anchor}
          onPick={(d) => {
            setAnchor(d)
            setFilters(false)
          }}
          items={items}
        />
        <Categories inRange={all} />
        <button type="button" className="link-btn self-start text-[length:calc(17px*var(--ft))]" onClick={() => setImporting(true)}>
          import from google...
        </button>
        {!narrow && <TaskList items={items} anchor={anchor} />}
      </aside>
      {importing && <GoogleImport onClose={() => setImporting(false)} />}
      <MoveChoice />

      <div className="time-main panel px">
        <div className="time-bar">
          <div className="flex items-center gap-2">
            <button type="button" className="btn btn-sm" onClick={() => step(-1)} aria-label="back" title="back (k)">
              &lt;
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setAnchor(today())} title="today (t)">
              today
            </button>
            <button type="button" className="btn btn-sm" onClick={() => step(1)} aria-label="forward" title="forward (j)">
              &gt;
            </button>
          </div>
          <h2 className="time-title">{title}</h2>
          <span className={narrow ? 'basis-full' : 'flex-1'} />
          {narrow && (
            <>
              <select className="field !w-auto" aria-label="view" value={view} onChange={(e) => setView(e.target.value as View)}>
                {VIEWS.filter((v) => !ON_PHONE[v.id]).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-sm" aria-expanded={filters} onClick={() => setFilters(true)}>
                filters
              </button>
              <span className="flex-1" />
              <button type="button" className="btn btn-sm btn-accent" onClick={() => newHere(0, 0)}>
                + new
              </button>
            </>
          )}
          <div className={`flex flex-wrap items-center gap-2 ${narrow ? 'hidden' : ''}`} role="group" aria-label="view">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" className="chip" aria-pressed={view === v.id} onClick={() => setView(v.id)} title={`${v.label} (${v.key})`}>
                {v.label}
              </button>
            ))}
            {view === 'months' && (
              <select className="field !w-auto" aria-label="how many months" value={layout} onChange={(e) => setLayout(e.target.value as Layout)}>
                {LAYOUTS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          {!narrow && (
            <button type="button" className="btn btn-sm btn-accent" title="new (c)" onClick={(e) => newHere(e.clientX - 280, e.clientY + 16)}>
              + new
            </button>
          )}
          <button type="button" className="btn btn-sm" aria-pressed={pinsOpen} onClick={() => setPinsOpen(!pinsOpen)} title="the pins beside the calendar, to drag onto it">
            pins
          </button>
          {!cut && !picking && ['3day', 'week', 'month', 'months', 'day'].includes(view) && (
            <button type="button" className="btn btn-sm" onClick={() => setPicking(true)} title="pick days and see only those">
              cut out
            </button>
          )}
        </div>
        {picking && (
          <div className="cut-bar">
            <span>
              &gt; pick days: press one, shift for a run. <b className="font-normal">{picked.length}</b> picked
              {picked.length > MAX_CUT ? ` (the first ${MAX_CUT} show)` : ''}
            </span>
            <span className="flex-1" />
            <button
              type="button"
              className="btn btn-sm btn-accent"
              disabled={picked.length === 0}
              onClick={() => {
                setCut(picked.slice(0, MAX_CUT))
                stopPicking()
              }}
            >
              show {Math.min(picked.length, MAX_CUT) || ''} days
            </button>
            <button type="button" className="btn btn-sm" onClick={stopPicking}>
              cancel
            </button>
          </div>
        )}
        {cut && (
          <div className="cut-bar">
            <span>&gt; only {cut.map((d) => short(d)).join(', ')}</span>
            <span className="flex-1" />
            <button type="button" className="btn btn-sm" onClick={() => setCut(null)}>
              back
            </button>
          </div>
        )}
        {isError && <p className="text-danger">&gt; the calendar could not be loaded.</p>}

        <div className="time-view" onTouchStart={swipeStart} onTouchEnd={swipeEnd}>
          {cut ? (
            <TimeGrid key={`cut-${cut.join()}`} days={cut} occ={occ} onDraft={setDraft} />
          ) : view === 'agenda' ? (
            <Agenda from={from} to={to} occ={occ} onMore={moreDays} />
          ) : view === 'tasks' ? (
            <TasksView items={items} anchor={anchor} />
          ) : view === 'month' ? (
            <MonthGrid {...monthStart(anchor)} occ={occ} onDraft={setDraft} onDay={openDay} pick={picking ? { days: new Set(picked), press: pressDay } : undefined} />
          ) : view === 'months' ? (
            <div className="months" style={{ gridTemplateColumns: `repeat(${lay.cols}, minmax(0, 1fr))` }}>
              {Array.from({ length: lay.count }, (_, i) => (
                <MonthGrid key={i} {...monthStart(addMonths(anchor, i))} occ={occ} onDraft={setDraft} onDay={openDay} compact pick={picking ? { days: new Set(picked), press: pressDay } : undefined} />
              ))}
            </div>
          ) : (
            <TimeGrid key={`${view}-${days[0]}`} days={days} occ={occ} onDraft={setDraft} pick={picking ? { days: new Set(picked), press: pressDay } : undefined} />
          )}
        </div>
      </div>
      {pinsOpen && <PinsPanel onClose={() => setPinsOpen(false)} />}
      {draft && <QuickCreate draft={draft} onClose={() => setDraft(null)} />}
    </section>
  )
}

/** A small month to jump around with; dots on days that have something. */
function MiniMonth({ anchor, onPick, items }: { anchor: string; onPick: (day: string) => void; items: Item[] }) {
  const [shown, setShown] = useState(() => monthStart(anchor))
  useEffect(() => setShown(monthStart(anchor)), [anchor])
  const days = useMemo(() => monthGrid(shown.year, shown.month).map(iso), [shown])
  const busy = useMemo(() => new Set(occurrences(items, days[0], days[41]).flatMap((o) => (o.date === o.end ? [o.date] : [o.date, o.end]))), [items, days])
  const t = today()
  const go = (n: number) => setShown(({ year, month }) => monthStart(iso(new Date(year, month + n, 1))))
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <button type="button" className="chip" onClick={() => go(-1)} aria-label="previous month">
          &lt;
        </button>
        <span className="pixel text-[length:calc(9px*var(--fp))] uppercase">
          {MONTHS[shown.month].slice(0, 3)} {shown.year}
        </span>
        <button type="button" className="chip" onClick={() => go(1)} aria-label="next month">
          &gt;
        </button>
      </div>
      <div className="mini">
        {DAYS.map((d) => (
          <span key={d} className="mini-head">
            {d[0]}
          </span>
        ))}
        {days.map((d) => (
          <button
            key={d}
            type="button"
            className="mini-day"
            data-other={parse(d).getMonth() !== shown.month || undefined}
            data-today={d === t || undefined}
            data-busy={busy.has(d) || undefined}
            aria-pressed={d === anchor}
            onClick={() => onPick(d)}
            title={short(d)}
          >
            {parse(d).getDate()}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Tasks the way Google Tasks keeps them: add one at the top; below, what is
 * late, what has no day, and what was ticked off lately.
 */
function TaskRow({ it }: { it: Item }) {
  const { update } = useItemChanges()
  const itemEntries = useItemEntries()
  return (
    <li className="task" data-done={it.status === 'done' || undefined} data-status={it.status ?? undefined} onContextMenu={(e) => openMenu(e, itemEntries(it))}>
      <input
        type="checkbox"
        className="check"
        checked={it.status === 'done'}
        aria-label={`done: ${titleOf(it)}`}
        onChange={(e) => update.mutate({ id: it.id, change: { status: e.target.checked ? 'done' : 'todo' } })}
      />
      <button type="button" className="task-title" onClick={() => openItem.set(it.id)}>
        {titleOf(it)}
      </button>
      {it.date && (
        <span className="task-time">
          {short(it.date)}
          {it.time ? ` ${it.time}` : ''}
        </span>
      )}
    </li>
  )
}

/** A line to add a task, and whether it goes on the day being looked at. */
function AddTask({ anchor }: { anchor: string }) {
  const { create } = useItemChanges()
  const [title, setTitle] = useState('')
  const [onDay, setOnDay] = useState(false)
  const t = today()
  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim()) return
    create.mutate({ item: { kind: 'task', title: title.trim(), date: onDay ? anchor : null } }, { onSuccess: () => setTitle('') })
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={add}>
      <input className="field" placeholder="add a task" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} aria-label="new task" />
      <label className="flex items-center gap-2 text-[length:calc(18px*var(--ft))]">
        <input type="checkbox" className="check check-sm" checked={onDay} onChange={(e) => setOnDay(e.target.checked)} />
        on {anchor === t ? 'today' : short(anchor)}
      </label>
    </form>
  )
}

/**
 * The tasks on their own, the way Google Tasks lists them: late, today, the
 * days ahead (a repeating task once, at its next day), no day, and done.
 */
function TasksView({ items, anchor }: { items: Item[]; anchor: string }) {
  const [showDone, setShowDone] = useState(false)
  const t = today()
  const { late, todays, ahead, someday, done } = useMemo(() => {
    const tasks = items.filter((it) => it.kind === 'task')
    const open = tasks.filter((it) => it.status !== 'done')
    // A repeat shows once: at its first day from today on.
    const next = new Map<string, string>()
    for (const o of occurrences(
      open.filter((it) => it.repeat),
      t,
      plusDays(t, TASK_REACH),
    )) {
      if (!next.has(o.item.id)) next.set(o.item.id, o.date)
    }
    const dayOf = (it: Item) => (it.repeat ? (next.get(it.id) ?? null) : it.date)
    const dated = open.filter((it) => dayOf(it)).map((it) => ({ it: { ...it, date: dayOf(it) }, day: dayOf(it)! }))
    const byDay = new Map<string, Item[]>()
    for (const { it, day } of dated.filter((d) => d.day > t).sort((a, b) => a.day.localeCompare(b.day) || (a.it.time ?? '').localeCompare(b.it.time ?? ''))) {
      byDay.set(day, [...(byDay.get(day) ?? []), it])
    }
    return {
      late: dated.filter((d) => d.day < t).map((d) => d.it),
      todays: dated.filter((d) => d.day === t).map((d) => d.it),
      ahead: [...byDay.entries()],
      someday: open.filter((it) => !it.date && !it.repeat),
      done: tasks
        .filter((it) => it.status === 'done')
        .sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
        .slice(0, 50),
    }
  }, [items, t])
  const list = (xs: Item[]) => (
    <ul>
      {xs.map((it) => (
        <TaskRow key={it.id} it={it} />
      ))}
    </ul>
  )
  return (
    <div className="tasks-view">
      <AddTask anchor={anchor} />
      {late.length > 0 && (
        <div>
          <span className="label text-danger">late</span>
          {list(late)}
        </div>
      )}
      <div>
        <span className="label">today</span>
        {todays.length === 0 ? <p className="dim">&gt; nothing due today.</p> : list(todays)}
      </div>
      {ahead.map(([day, xs]) => (
        <div key={day}>
          <span className="label">{day === plusDays(t, 1) ? 'tomorrow' : short(day)}</span>
          {list(xs)}
        </div>
      ))}
      <div>
        <span className="label">no day</span>
        {someday.length === 0 ? <p className="dim">&gt; nothing waiting.</p> : list(someday)}
      </div>
      {done.length > 0 && (
        <div>
          <button type="button" className="label link-btn" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
            done ({done.length}) {showDone ? 'v' : '>'}
          </button>
          {showDone && list(done)}
        </div>
      )}
    </div>
  )
}

function TaskList({ items, anchor }: { items: Item[]; anchor: string }) {
  const [showDone, setShowDone] = useState(false)
  const t = today()
  const tasks = items.filter((it) => it.kind === 'task')
  const late = tasks.filter((it) => it.date && it.date < t && it.status !== 'done' && !it.repeat)
  const someday = tasks.filter((it) => !it.date && it.status !== 'done')
  const done = tasks.filter((it) => !it.date && it.status === 'done')
  const row = (it: Item) => <TaskRow key={it.id} it={it} />
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <h3 className="section-title uppercase !p-0">tasks</h3>
      <AddTask anchor={anchor} />
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
        {late.length > 0 && (
          <div>
            <span className="label text-danger">late</span>
            <ul>{late.map(row)}</ul>
          </div>
        )}
        <div>
          <span className="label">no day</span>
          {someday.length === 0 ? <p className="dim">&gt; nothing waiting.</p> : <ul>{someday.map(row)}</ul>}
        </div>
        {done.length > 0 && (
          <div>
            <button type="button" className="label link-btn" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}>
              done ({done.length}) {showDone ? 'v' : '>'}
            </button>
            {showDone && <ul>{done.map(row)}</ul>}
          </div>
        )}
      </div>
      <p className="dim hidden text-[length:calc(16px*var(--ft))] leading-tight xl:block">
        <KeyCap cap="d" />
        <KeyCap cap="x" />
        <KeyCap cap="w" />
        <KeyCap cap="m" />
        <KeyCap cap="g" /> views · <KeyCap cap="t" /> today · <KeyCap cap="c" /> new
      </p>
    </div>
  )
}

/**
 * The calendars, like Google's list: grouped (me, study, work, projects),
 * each with its colour and a box to switch it off; a group switches off as
 * a whole ("projects" starts off). Open one to switch off parts of it (a
 * course, a type); "edit" sets its name, colour, group and colours by tag.
 * Built from the items' tags; the settings come from lib/calendars.ts.
 */
function Categories({ inRange }: { inRange: Item[] }) {
  // Categories of everything, not only of what this range shows, so one
  // that was switched off does not vanish from the list.
  const { data: recent = [] } = useItems({})
  const everything = useMemo(() => {
    const seen = new Map<string, Item>()
    for (const it of [...recent, ...inRange]) seen.set(it.id, it)
    return [...seen.values()]
  }, [recent, inRange])
  const cats = useMemo(() => categories(everything), [everything])
  const cals = useCalendars()
  const groupOf = useGroupOf(everything)
  const off = useStore(hidden)
  const [open, setOpen] = useState<string | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  if (cats.length === 0 || (cats.length === 1 && cats[0].tag === NONE)) return null

  const toggle = (list: 'tops' | 'facets' | 'groups', key: string) => {
    const has = off[list].includes(key)
    setHidden({ ...off, [list]: has ? off[list].filter((k) => k !== key) : [...off[list], key] })
  }
  const only = (tag: string) =>
    setHidden({
      tops: cats.map((c) => c.tag).filter((t) => t !== tag),
      facets: off.facets.filter((f) => f.startsWith(`${tag}|`)),
      groups: off.groups.filter((g) => g !== groupOf(tag)),
    })
  const any = off.tops.length > 0 || off.facets.length > 0 || off.groups.some((g) => g !== 'projects')

  const row = (c: (typeof cats)[number]) => {
    const on = !off.tops.includes(c.tag)
    const name = nameOf(c.tag, cals)
    const color = c.tag === NONE ? null : cals.get(c.tag)?.color
    return (
      <li key={c.tag || '-'}>
        <div className="cat-row">
          <input
            type="checkbox"
            className="check check-sm"
            checked={on}
            aria-label={`show ${name}`}
            onChange={() => toggle('tops', c.tag)}
            style={color ? { background: `var(--c${color})` } : undefined}
          />
          <button type="button" className="cat-name" aria-expanded={c.facets.length ? open === c.tag : undefined} onClick={() => setOpen(open === c.tag ? null : c.tag)}>
            {name}
            {c.facets.length > 0 && <span className="dim"> {open === c.tag ? 'v' : '>'}</span>}
          </button>
          <button type="button" className="chip cat-only" onClick={() => only(c.tag)} title={`show only ${name}`}>
            only
          </button>
          {c.tag !== NONE && (
            <button type="button" className="chip cat-only" onClick={() => setEditing(c.tag)} title={`edit ${name}: colour, group, colours by tag`}>
              edit
            </button>
          )}
        </div>
        {open === c.tag &&
          c.facets.map((f) => (
            <div key={f.key} className="cat-facet">
              <span className="label">{f.key}</span>
              <div className="flex flex-wrap gap-1">
                {f.values.map((v) => {
                  const key = `${c.tag}|${f.key}:${v.value}`
                  return (
                    <button key={v.value} type="button" className="chip" aria-pressed={!off.facets.includes(key)} onClick={() => toggle('facets', key)} title={`${v.count} items`}>
                      {v.value}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
      </li>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <h3 className="section-title uppercase !p-0">calendars</h3>
        <span className="flex-1" />
        <button type="button" className="chip" onClick={() => setEditing(ALL)} title="types of tickets: their colour, card and notebook chapter">
          types
        </button>
        {any && (
          <button type="button" className="chip" onClick={() => setHidden({ tops: [], facets: [], groups: ['projects'] })}>
            all
          </button>
        )}
      </div>
      <ul className="cats">
        {GROUPS.map((g) => {
          const list = cats.filter((c) => c.tag !== NONE && groupOf(c.tag) === g.id)
          if (list.length === 0) return null
          const on = !off.groups.includes(g.id)
          return (
            <li key={g.id} className="cat-group">
              <label className="cat-group-head">
                <input type="checkbox" className="check check-sm" checked={on} onChange={() => toggle('groups', g.id)} />
                <span className="label !m-0">{g.label}</span>
                {!on && <span className="dim text-[length:calc(16px*var(--ft))]">({list.length} hidden)</span>}
              </label>
              {on && <ul>{list.map(row)}</ul>}
            </li>
          )
        })}
        {cats.filter((c) => c.tag === NONE).map(row)}
      </ul>
      {editing === ALL && <TypesSheet onClose={() => setEditing(null)} />}
      {editing && editing !== ALL && <CalendarEdit tag={editing} cats={cats} onClose={() => setEditing(null)} />}
    </div>
  )
}

/**
 * One calendar's settings: name, colour, group, and colours by tag for the
 * tags its items have. For "*": the colours by tag every calendar shares.
 */
function CalendarEdit({ tag, cats, onClose }: { tag: string; cats: ReturnType<typeof categories>; onClose: () => void }) {
  const cals = useCalendars()
  const save = useSaveCalendar()
  const now = cals.get(tag)
  const shared = tag === ALL
  const [name, setName] = useState(now?.name ?? '')
  const [color, setColor] = useState<number | null>(now?.color ?? null)
  const [group, setGroup] = useState<CalendarGroup>(now?.group ?? 'me')
  const [tagColors, setTagColors] = useState<Record<string, number>>(now?.tag_colors ?? (shared ? DEFAULT_TAG_COLORS : {}))
  const [reminders, setReminders] = useState<number[] | null>(now?.reminders ?? null)
  // The tags to colour: this calendar's own facets, or everyone's for "*".
  const facets = useMemo(() => {
    const out = new Set<string>(Object.keys(tagColors))
    for (const c of cats) if (shared || c.tag === tag) for (const f of c.facets) for (const v of f.values) out.add(`${f.key}:${v.value}`)
    return [...out].sort()
  }, [cats, tag, shared, tagColors])
  const setTag = (f: string, c: number | null) =>
    setTagColors((t) => {
      const next = { ...t }
      if (c) next[f] = c
      else delete next[f]
      return next
    })
  const swatches = (value: number | null, pick: (c: number | null) => void, label: string) => (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      <button type="button" className="swatch" title="no colour" aria-pressed={value === null} onClick={() => pick(null)}>
        <span className="swatch-none" />
      </button>
      {COLORS.map((c) => (
        <button key={c.id} type="button" className="swatch" title={c.label} aria-pressed={value === c.id} onClick={() => pick(c.id)}>
          <span style={{ background: `var(--c${c.id})` }} />
        </button>
      ))}
    </div>
  )
  return (
    <>
      <div className="sheet-scrim" onClick={onClose} aria-hidden />
      <div className="panel px-raised cal-edit" role="dialog" aria-label={shared ? 'colours by tag' : `calendar ${tag}`}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="section-title uppercase !p-0">{shared ? 'colours by tag, every calendar' : `calendar: ${tag}`}</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="close">
            x
          </button>
        </div>
        {!shared && (
          <>
            <label className="flex flex-col gap-1">
              <span className="label !m-0">name</span>
              <input className="field" value={name} maxLength={60} placeholder={tag} onChange={(e) => setName(e.target.value)} />
            </label>
            <span className="label !m-0">colour</span>
            {swatches(color, setColor, 'colour')}
            <span className="label !m-0">reminders for its items</span>
            <ReminderChips value={reminders} onChange={setReminders} defaultLabel="usual" />
            <label className="flex flex-col gap-1">
              <span className="label !m-0">group</span>
              <select className="field" value={group} onChange={(e) => setGroup(e.target.value as CalendarGroup)}>
                {GROUPS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <span className="label !m-0">colours by tag</span>
        <p className="dim text-[length:calc(16px*var(--ft))]">
          &gt; {shared ? 'a tag here colours items in any calendar, unless the calendar sets its own.' : "beats the calendar's colour; an item's own colour beats this."}
        </p>
        {facets.length === 0 && <p className="dim">&gt; no key:value tags yet (type:exam, course:rf...).</p>}
        <ul className="flex flex-col gap-2">
          {facets.map((f) => (
            <li key={f} className="flex flex-col gap-1">
              <span>{f}</span>
              {swatches(tagColors[f] ?? null, (c) => setTag(f, c), `colour of ${f}`)}
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn btn-sm btn-accent"
            disabled={save.isPending}
            onClick={() => save.mutate({ tag, name: name.trim(), color, group, tag_colors: tagColors, reminders: shared ? null : reminders }, { onSuccess: onClose })}
          >
            save
          </button>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            cancel
          </button>
        </div>
      </div>
    </>
  )
}
