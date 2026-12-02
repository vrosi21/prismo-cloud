import { useMemo, useState, type CSSProperties } from 'react'
import type { ItemType, TypeStyle } from '../api'
import { COLORS } from '../lib/items'
import { keyFromName, STYLES, useDeleteType, useSaveType, useTypes } from '../lib/types'

// The types of tickets, made and changed by the owner: a name, a colour, how
// the card is drawn, and the notebook chapter its notes go under. A row
// shows a sample card; pressing it opens its settings.

export const sampleStyle = (color: number | null): CSSProperties => ({ '--tc': color ? `var(--c${color})` : 'var(--accent)' }) as CSSProperties

/** A small card drawn the way a ticket of this style and colour is. */
export function TypeSample({ name, style, color }: { name: string; style: TypeStyle; color: number | null }) {
  return (
    <span className="ticket ticket-sample" data-style={style} style={sampleStyle(color)}>
      <span className="ticket-title">{name}</span>
    </span>
  )
}

function TypeRow({ t, open, onOpen }: { t: ItemType; open: boolean; onOpen: () => void }) {
  const save = useSaveType()
  const remove = useDeleteType()
  const [name, setName] = useState(t.name)
  const [chapter, setChapter] = useState(t.chapter)
  const put = (change: Partial<ItemType>) => save.mutate({ ...t, ...change })
  return (
    <li className="type-row">
      <button type="button" className="type-head" aria-expanded={open} onClick={onOpen}>
        <TypeSample name={t.name} style={t.style} color={t.color} />
        <span className="dim">type:{t.key}</span>
        {t.chapter && <span className="dim">· notes under "{t.chapter}"</span>}
      </button>
      {open && (
        <div className="type-edit">
          <label className="flex flex-col gap-1">
            <span className="label !m-0">name</span>
            <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== t.name && put({ name: name.trim() })} />
          </label>
          <span className="label !m-0">colour</span>
          <div className="flex flex-wrap gap-1">
            <button type="button" className="swatch" title="the accent" aria-pressed={t.color === null} onClick={() => put({ color: null })}>
              <span className="swatch-none" />
            </button>
            {COLORS.map((c) => (
              <button key={c.id} type="button" className="swatch" title={c.label} aria-pressed={t.color === c.id} onClick={() => put({ color: c.id })}>
                <span style={{ background: `var(--c${c.id})` }} />
              </button>
            ))}
          </div>
          <span className="label !m-0">card</span>
          <div className="flex flex-wrap gap-2" role="group" aria-label="card style">
            {STYLES.map((s) => (
              <button key={s.id} type="button" className="type-style" aria-pressed={t.style === s.id} onClick={() => put({ style: s.id })} title={s.label}>
                <TypeSample name={s.label} style={s.id} color={t.color} />
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1">
            <span className="label !m-0">notes go under the chapter</span>
            <input
              className="field"
              value={chapter}
              maxLength={40}
              placeholder="none: Labs, Exams..."
              onChange={(e) => setChapter(e.target.value)}
              onBlur={() => chapter.trim() !== t.chapter && put({ chapter: chapter.trim() })}
            />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={t.progress} onChange={(e) => put({ progress: e.target.checked })} />
            <span>its items show a progress bar (projects do)</span>
          </label>
          <button
            type="button"
            className="link-btn self-start text-danger"
            onClick={() => window.confirm(`remove the type "${t.name}"? tickets keep their tag type:${t.key}.`) && remove.mutate(t.key)}
          >
            remove this type
          </button>
        </div>
      )}
    </li>
  )
}

/** Every type, and a way to make one. */
export function TypesList() {
  const types = useTypes()
  const save = useSaveType()
  const [open, setOpen] = useState<string | null>(null)
  const [fresh, setFresh] = useState('')
  const list = useMemo(() => [...types.values()].sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name)), [types])
  const add = () => {
    const name = fresh.trim()
    const key = keyFromName(name)
    if (!name || !key) return
    if (types.has(key)) {
      setOpen(key)
      setFresh('')
      return
    }
    save.mutate(
      { key, name, color: null, style: 'bar', chapter: '', sort: (list.at(-1)?.sort ?? 0) + 10, progress: false },
      {
        onSuccess: () => {
          setOpen(key)
          setFresh('')
        },
      },
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-1">
        {list.map((t) => (
          <TypeRow key={`${t.key}:${t.name}:${t.chapter}`} t={t} open={open === t.key} onOpen={() => setOpen(open === t.key ? null : t.key)} />
        ))}
      </ul>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input className="field" placeholder="a new type: call, deadline..." value={fresh} maxLength={40} onChange={(e) => setFresh(e.target.value)} aria-label="new type" />
        <button type="submit" className="btn btn-sm btn-accent" disabled={!keyFromName(fresh)}>
          + type
        </button>
      </form>
    </div>
  )
}

/** The types in a sheet, from the calendar's side panel. */
export function TypesSheet({ onClose }: { onClose: () => void }) {
  return (
    <>
      <div className="sheet-scrim" onClick={onClose} aria-hidden />
      <div className="panel px-raised cal-edit" role="dialog" aria-modal="true" aria-label="types">
        <div className="flex items-center justify-between gap-2">
          <h3 className="section-title uppercase !p-0">types of tickets</h3>
          <button type="button" className="btn btn-sm" onClick={onClose} aria-label="close">
            x
          </button>
        </div>
        <p className="dim text-[length:calc(16px*var(--ft))]">&gt; a ticket takes its type's colour and card; it can set its own in its edit form.</p>
        <TypesList />
      </div>
    </>
  )
}
