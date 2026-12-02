import { useMemo, useState, type CSSProperties } from 'react'
import type { Item } from '../api'
import { MONTHS, short } from '../lib/days'
import { crumbsOf } from '../lib/folders'
import { lookout, openItemAs, openOnLookout, titleOf, useItemChanges, useItems } from '../lib/items'
import { openMenu } from '../lib/menu'
import { plainExcerpt } from '../lib/minimd'
import { useFolderTree } from '../lib/queries'
import { useFolderEntries, useItemEntries } from './Menus'
import { Cube, FolderIcon, KindIcon } from './sprites'
import { ItemProgress } from './Progress'

// A folder opened from the lookout's list: what is in it, as tiles. By
// default boards, then notebooks, then tasks and events, each sorted; or
// by the month they were changed in; or all together. Folders inside it
// come first. The choice is remembered.

export const FOLDER = 'folder:'
/** The lookout value that opens a folder ("" for the top of the library). */
export const folderKey = (id: string | null) => `${FOLDER}${id ?? ''}`

type Group = 'kind' | 'month' | 'none'
type Sort = 'name' | 'changed-new' | 'changed-old' | 'made-new' | 'made-old'

const GROUPS: { id: Group; label: string }[] = [
  { id: 'kind', label: 'boards, notebooks, tasks' },
  { id: 'month', label: 'by month changed' },
  { id: 'none', label: 'all together' },
]
const SORTS: { id: Sort; label: string }[] = [
  { id: 'name', label: 'name a-z' },
  { id: 'changed-new', label: 'changed: newest first' },
  { id: 'changed-old', label: 'changed: oldest first' },
  { id: 'made-new', label: 'made: newest first' },
  { id: 'made-old', label: 'made: oldest first' },
]
const KEY = 'prismo.folderview'

function load(): { group: Group; sort: Sort } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { group?: Group; sort?: Sort }
    return { group: GROUPS.some((g) => g.id === v.group) ? v.group! : 'kind', sort: SORTS.some((s) => s.id === v.sort) ? v.sort! : 'name' }
  } catch {
    return { group: 'kind', sort: 'name' }
  }
}

const compare: Record<Sort, (a: Item, b: Item) => number> = {
  name: (a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true, sensitivity: 'base' }),
  'changed-new': (a, b) => b.updated_at.localeCompare(a.updated_at),
  'changed-old': (a, b) => a.updated_at.localeCompare(b.updated_at),
  'made-new': (a, b) => b.created_at.localeCompare(a.created_at),
  'made-old': (a, b) => a.created_at.localeCompare(b.created_at),
}

const KIND_SECTIONS: { title: string; kinds: Item['kind'][] }[] = [
  { title: 'boards', kinds: ['board'] },
  { title: 'notebooks', kinds: ['notebook'] },
  { title: 'tasks & events', kinds: ['task', 'event'] },
]

const monthOf = (at: string) => {
  const d = new Date(at)
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`
}

function open(it: Item) {
  if (it.kind === 'notebook' || it.kind === 'board') openOnLookout(it.id)
  else openItemAs(it.id)
}

function Tile({ it }: { it: Item }) {
  const entries = useItemEntries()
  const { update } = useItemChanges()
  return (
    <div
      className="item-tile folder-tile-item"
      style={it.color ? ({ '--tile': `var(--c${it.color})` } as CSSProperties) : undefined}
      data-kind={it.kind}
      data-done={it.status === 'done' || undefined}
      onContextMenu={(e) => openMenu(e, entries(it))}
    >
      <button type="button" className="flex min-w-0 flex-col gap-1 text-left" data-nav-item onClick={() => open(it)}>
        <span className="flex items-center gap-2">
          {it.kind === 'notebook' || it.kind === 'board' ? <KindIcon kind={it.kind} /> : <span className="kind-tag" data-kind={it.kind}>{it.kind}</span>}
          <span className="min-w-0 flex-1 truncate">{titleOf(it)}</span>
        </span>
        {it.excerpt && <span className="item-tile-text">{plainExcerpt(it.excerpt, 90)}</span>}
        <ItemProgress it={it} />
        <span className="dim text-[length:calc(15px*var(--ft))]">
          {it.date ? `${short(it.date)}${it.time ? ` ${it.time}` : ''} · ` : ''}changed {short(it.updated_at.slice(0, 10))}
        </span>
      </button>
      {it.status && (
        <label className="flex items-center gap-2 text-[length:calc(15px*var(--ft))]">
          <input
            type="checkbox"
            className="check-sm"
            checked={it.status === 'done'}
            onChange={(e) => update.mutate({ id: it.id, change: { status: e.target.checked ? 'done' : 'todo' } })}
          />
          {it.status}
        </label>
      )}
    </div>
  )
}

export function FolderView({ id }: { id: string | null }) {
  const tree = useFolderTree()
  const { create } = useItemChanges()
  const folderEntries = useFolderEntries()
  const [opts, setOpts] = useState(load)
  const set = (change: Partial<typeof opts>) => {
    const next = { ...opts, ...change }
    setOpts(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      /* not remembered */
    }
  }
  const { data = [], isPending } = useItems({ collection: id ?? 'none' })
  const folder = id ? tree.byId.get(id) : undefined
  const crumbs = id ? crumbsOf(tree, id) : []
  const inside = id ? (folder?.children ?? []) : tree.roots
  const items = useMemo(() => [...data].sort(compare[opts.sort]), [data, opts.sort])

  const sections = useMemo(() => {
    if (opts.group === 'kind') return KIND_SECTIONS.map((s) => ({ title: s.title, list: items.filter((it) => s.kinds.includes(it.kind)) })).filter((s) => s.list.length)
    if (opts.group === 'month') {
      const by = new Map<string, Item[]>()
      for (const it of items) by.set(monthOf(it.updated_at), [...(by.get(monthOf(it.updated_at)) ?? []), it])
      return [...by.entries()].map(([title, list]) => ({ title, list }))
    }
    return items.length ? [{ title: '', list: items }] : []
  }, [items, opts.group])

  const make = (kind: 'notebook' | 'board') => create.mutate({ item: { kind, title: '', collection_id: id } }, { onSuccess: (it) => openOnLookout(it.id) })

  return (
    <div className="folder-view panel px">
      <div className="folder-view-head">
        <nav className="flex flex-wrap items-center gap-1" aria-label="where">
          <button type="button" className="link-btn" onClick={() => lookout.set(folderKey(null))}>
            library
          </button>
          {crumbs.map((c) => (
            <span key={c.id} className="flex items-center gap-1">
              <span className="dim">/</span>
              <button type="button" className="link-btn" aria-current={c.id === id ? 'page' : undefined} onClick={() => lookout.set(folderKey(c.id))}>
                {c.name}
              </button>
            </span>
          ))}
        </nav>
        <h2 className="flex items-center gap-2 uppercase">
          <FolderIcon scale={2} />
          {folder?.name ?? 'the library'}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-sm btn-accent" disabled={create.isPending} onClick={() => make('notebook')}>
            + notebook
          </button>
          <button type="button" className="btn btn-sm btn-accent" disabled={create.isPending} onClick={() => make('board')}>
            + board
          </button>
          <span className="flex-1" />
          <select className="field !w-auto" aria-label="group" value={opts.group} onChange={(e) => set({ group: e.target.value as Group })}>
            {GROUPS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.label}
              </option>
            ))}
          </select>
          <select className="field !w-auto" aria-label="sort" value={opts.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="folder-view-body">
        {inside.length > 0 && (
          <section>
            <h3 className="section-title uppercase">folders</h3>
            <div className="folder-view-folders">
              {inside.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="folder-chip"
                  onClick={() => lookout.set(folderKey(f.id))}
                  onContextMenu={(e) => openMenu(e, folderEntries(f.id, [{ label: 'open', run: () => lookout.set(folderKey(f.id)) }, 'sep']))}
                >
                  <FolderIcon scale={1} />
                  <span className="truncate">{f.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}
        {isPending && <Cube size={32} label="loading" />}
        {!isPending && sections.length === 0 && <p className="dim">&gt; nothing in here yet: no notebooks, boards or tasks.</p>}
        {sections.map((s) => (
          <section key={s.title || 'all'}>
            {s.title && (
              <h3 className="section-title uppercase">
                {s.title} <span className="dim">({s.list.length})</span>
              </h3>
            )}
            <div className="item-tiles">
              {s.list.map((it) => (
                <Tile key={it.id} it={it} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
