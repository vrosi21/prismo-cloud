import { useState, type FormEvent } from 'react'
import type { Item } from '../api'
import { relDay } from '../lib/days'
import { stepCount, useFamily } from '../lib/family'
import { openItem, titleOf, useItemChanges, useItems } from '../lib/items'
import { openMenu } from '../lib/menu'
import { useItemEntries } from './Menus'

// The steps of a ticket: listed under it (on the pinboard, in its window),
// ticked off there, and added with one line. A step keeps the parent's
// category and folder, so it shows in the same places.

export function StepList({ parent, open = true }: { parent: Item; open?: boolean }) {
  const family = useFamily()
  const { update } = useItemChanges()
  const entries = useItemEntries()
  const steps = family.stepsOf(parent.id).filter((s) => open || s.status !== 'done')
  if (steps.length === 0) return null
  return (
    <ul className="steps">
      {steps.map((s) => (
        <li key={s.id} className="step" data-done={s.status === 'done' || undefined} onContextMenu={(e) => openMenu(e, entries(s))}>
          {s.status ? (
            <input
              type="checkbox"
              className="check check-sm"
              checked={s.status === 'done'}
              aria-label={`done: ${titleOf(s)}`}
              onChange={(e) => update.mutate({ id: s.id, change: { status: e.target.checked ? 'done' : 'todo' } })}
            />
          ) : (
            <span className="step-dot" aria-hidden />
          )}
          <button type="button" className="step-title" onClick={() => openItem.set(s.id)} title="open it">
            {titleOf(s)}
          </button>
          {s.date && <span className="dim shrink-0">{relDay(s.date)}</span>}
        </li>
      ))}
    </ul>
  )
}

/** "1/3 steps", or nothing when it has none. */
export function StepCount({ parent }: { parent: Pick<Item, 'id'> }) {
  const family = useFamily()
  const { done, total } = stepCount(family.stepsOf(parent.id))
  return total ? (
    <span className="step-count" title={`${done} of its ${total} steps done`}>
      {done}/{total} steps
    </span>
  ) : null
}

/** One line to add a step; Enter adds it and leaves the line ready for the next. */
export function AddStep({ parent }: { parent: Item }) {
  const { create } = useItemChanges()
  const [title, setTitle] = useState('')
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = title.trim()
    if (!t) return
    // The parent's categories (dsai, course:rl), not its pin or its type.
    const tags = (parent.tags ?? []).filter((x) => !x.startsWith('pin:') && !x.startsWith('type:') && !x.startsWith('style:') && !x.startsWith('gid:'))
    create.mutate({ item: { kind: 'task', title: t, parent_id: parent.id, tags, collection_id: parent.collection_id } }, { onSuccess: () => setTitle('') })
  }
  return (
    <form className="flex items-center gap-2" onSubmit={submit}>
      <input className="field min-w-0 flex-1" value={title} maxLength={200} placeholder="+ a step" aria-label="a new step" onChange={(e) => setTitle(e.target.value)} />
      {title.trim() && (
        <button type="submit" className="btn btn-sm btn-accent" disabled={create.isPending}>
          add
        </button>
      )}
    </form>
  )
}

/** In the edit form: which ticket this one is a step of. */
export function ParentPick({ item }: { item: Item }) {
  const family = useFamily()
  const { update } = useItemChanges()
  const [picking, setPicking] = useState(false)
  const [q, setQ] = useState('')
  const { data: all = [] } = useItems({})
  const parent = family.parentOf(item)
  const set = (parent_id: string | null) => {
    setPicking(false)
    setQ('')
    if (parent_id !== item.parent_id) update.mutate({ id: item.id, change: { parent_id } })
  }
  if (!picking)
    return (
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {parent ? (
          <button type="button" className="link-btn min-w-0 truncate" onClick={() => openItem.set(parent.id)} title="open it">
            {titleOf(parent)}
          </button>
        ) : (
          <span className="dim">nothing: a ticket of its own</span>
        )}
        <button type="button" className="btn btn-sm" onClick={() => setPicking(true)}>
          {parent ? 'change' : 'make it a step of...'}
        </button>
        {parent && (
          <button type="button" className="chip" onClick={() => set(null)} title="no longer a step">
            x
          </button>
        )}
      </div>
    )
  // Tasks and events, not this one or anything under it, open ones first.
  const below = family.below(item.id)
  const words = q.trim().toLowerCase()
  const found = all
    .filter((it) => (it.kind === 'task' || it.kind === 'event') && !below.has(it.id) && (!words || titleOf(it).toLowerCase().includes(words)))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || Number(!family.stepsOf(b.id).length) - Number(!family.stepsOf(a.id).length))
    .slice(0, 8)
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <input
        className="field"
        autoFocus
        placeholder="find the ticket it is a step of"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            setPicking(false)
          }
        }}
      />
      {found.map((f) => (
        <button key={f.id} type="button" className="link-btn text-left" onClick={() => set(f.id)}>
          <span className="kind-tag" data-kind={f.kind}>
            {f.kind}
          </span>{' '}
          {titleOf(f)}
          {family.stepsOf(f.id).length > 0 && <span className="dim"> · {family.stepsOf(f.id).length} steps</span>}
        </button>
      ))}
      {found.length === 0 && <span className="dim">&gt; no ticket matches.</span>}
      <button type="button" className="btn btn-sm self-start" onClick={() => setPicking(false)}>
        cancel
      </button>
    </div>
  )
}
