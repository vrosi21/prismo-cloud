import { useMemo, type CSSProperties, type ReactNode } from 'react'
import type { Item } from '../api'
import { DAYS, MONTHS, nextOf, occurrences, parse, plusDays, relDay, weekday, type Occurrence } from '../lib/days'
import { openAnywhere, openItem, titleOf, useItemChanges } from '../lib/items'
import { useFamily } from '../lib/family'
import { openMenu } from '../lib/menu'
import { miniMarkdown } from '../lib/minimd'
import { pinOf, sectionsOf, withPin } from '../lib/pins'
import { useItems } from '../lib/items'
import { openAt } from '../lib/repeats'
import { useStore } from '../lib/store'
import { facetsOf } from '../lib/categories'
import { useLookOf } from '../lib/types'
import { useItemEntries } from './Menus'
import { ticketColor, useTick, whenOf } from './Ticket'
import { TicketNotes } from './TicketNotes'
import { FacetChip } from './FacetChip'
import { ItemProgress } from './Progress'
import { AddStep, StepCount, StepList } from './Steps'

// An item to read: what it is, when, its text, what it links to, its
// notes. "edit" turns the same window into the form (ItemForm).

const REPEAT_WORDS: Record<string, string> = { daily: 'every day', weekly: 'every week', monthly: 'every month', yearly: 'every year' }

const dayName = (day: string) => {
  const d = parse(day)
  return `${DAYS[weekday(d)].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`
}

/** The appearance being looked at: the one it was opened on, else the next. */
function useAppearance(item: Item): Occurrence | null {
  const at = useStore(openAt)
  return useMemo(() => {
    if (!item.date) return null
    const orig = at?.id === item.id ? at.orig : null
    if (orig) return occurrences([item], plusDays(orig, -40), plusDays(orig, 40)).find((o) => o.orig === orig) ?? nextOf(item)
    return nextOf(item)
  }, [item, at])
}

export function ItemRead({ item, onEdit, onClose }: { item: Item; onEdit: () => void; onClose: () => void }) {
  const lookOf = useLookOf()
  const look = lookOf(item)
  const { update } = useItemChanges()
  const entries = useItemEntries()
  const o = useAppearance(item)
  const facets = facetsOf(item).filter((t) => !t.startsWith('type:'))
  const pin = pinOf(item)
  const { data: everything = [] } = useItems({})
  const pinIn = (e: React.MouseEvent) => {
    const set = (section: string | null) => update.mutate({ id: item.id, change: { tags: withPin(item.tags ?? [], section) } })
    const sections = sectionsOf(everything).filter((s) => s !== pin)
    openMenu(e, [
      { heading: pin ? `pinned in ${pin}` : 'pin it in' },
      ...sections.map((s) => ({ label: s, run: () => set(s) })),
      {
        label: 'a new section...',
        run: () => {
          const name = window.prompt('a new section of the pinboard, e.g. "study" or "this week"')
          if (name?.trim()) set(name.trim())
        },
      },
      ...(pin ? (['sep', { label: 'unpin', run: () => set(null) }] as const) : []),
    ])
  }
  const tick = useTick()
  // Done: the task, the one-off event, or this day of a repeating event.
  const done = (o?.item.status ?? item.status) === 'done'
  const canTick = item.kind === 'task' || item.kind === 'event'
  const body = item.body?.trim() ?? ''
  const parent = useFamily().parentOf(item)

  const when: ReactNode = o ? (
    <>
      <b className="font-normal">{relDay(o.date)}</b>
      {relDay(o.date) !== dayName(o.date) && <span className="dim"> · {dayName(o.date)}</span>}
      <span> · {whenOf(o)}</span>
      {item.repeat && (
        <span className="dim">
          {' '}
          · {REPEAT_WORDS[item.repeat]}
          {item.repeat_until ? ` until ${dayName(item.repeat_until)}` : ''}
        </span>
      )}
    </>
  ) : item.kind === 'task' ? (
    <span className="dim">no day</span>
  ) : null

  return (
    <div className="item-read" style={ticketColor(look.color) as CSSProperties}>
      <div className="item-read-top">
        <span className="ticket ticket-sample" data-style={look.style}>
          <span className="ticket-dot" aria-hidden />
          <span className="ticket-title">{look.type?.name ?? item.kind}</span>
        </span>
        {look.calendar && <span className="ticket-cal">{look.calendar.name}</span>}
        <span className="flex-1" />
        <button type="button" className="btn btn-sm" aria-pressed={Boolean(pin)} onClick={pinIn} title={pin ? `pinned in ${pin}` : 'put it on its pinboard'}>
          {pin ? 'pinned' : 'pin'}
        </button>
        <button type="button" className="btn btn-sm btn-accent" onClick={onEdit}>
          edit
        </button>
        <button type="button" className="btn btn-sm" onClick={(e) => openMenu(e, entries(item).slice(1))} aria-label="more" title="more: pin, move, trash">
          ...
        </button>
        <button type="button" className="btn btn-sm" onClick={onClose} aria-label="close">
          x
        </button>
      </div>

      <div className="item-read-title">
        {canTick && (
          <input
            type="checkbox"
            className="ticket-check"
            checked={done}
            aria-label={item.repeat && item.kind === 'event' ? 'done, this day' : 'done'}
            onChange={(e) => (o ? tick(o, e.target.checked) : update.mutate({ id: item.id, change: { status: e.target.checked ? 'done' : 'todo' } }))}
          />
        )}
        <h2 data-done={done || undefined}>{titleOf(item)}</h2>
      </div>
      {when && <p className="item-read-when">{when}</p>}
      {parent && (
        <p className="item-read-when">
          <span className="dim">a step of </span>
          <button type="button" className="link-btn" onClick={() => openItem.set(parent.id)}>
            {titleOf(parent)}
          </button>
        </p>
      )}
      <ItemProgress it={item} />
      {(facets.length > 0 || pin || item.status === 'doing' || item.status === 'waiting') && (
        <div className="flex flex-wrap gap-1">
          {item.status === 'doing' || item.status === 'waiting' ? <span className="status-pill">{item.status}</span> : null}
          {pin && <span className="tag-chip">pinned in {pin}</span>}
          {facets.map((f) => (
            <FacetChip key={f} tag={f} calendar={look.calendar?.tag ?? null} showKey={!f.startsWith('course:')} />
          ))}
        </div>
      )}

      {body ? (
        <div className="item-read-body" dangerouslySetInnerHTML={{ __html: miniMarkdown(body) }} />
      ) : (
        <button type="button" className="link-btn self-start dim" onClick={onEdit}>
          &gt; no text yet: add some
        </button>
      )}

      {canTick && (
        <div className="flex flex-col gap-1">
          <span className="label !m-0 flex items-center gap-2">
            steps <StepCount parent={item} />
          </span>
          <StepList parent={item} />
          <AddStep parent={item} />
        </div>
      )}

      {(item.kind === 'task' || item.kind === 'event') && <TicketNotes item={item} appearance={o} />}

      {(item.links?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1">
          <span className="label !m-0">linked</span>
          <ul className="flex flex-wrap gap-1">
            {item.links!.map((l) => (
              <li key={l.id}>
                <button type="button" className="tag-chip link-btn" onClick={() => openAnywhere(l)}>
                  {l.kind} · {l.title || `untitled ${l.kind}`}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
