import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api, type Folder } from '../api'
import { crumbsOf, type FolderNode } from '../lib/folders'
import { errorText, log } from '../lib/log'
import { useNarrow } from '../lib/narrow'
import { useFolderTree, useRefreshLibrary } from '../lib/queries'
import { FolderIcon, Twist } from './sprites'

// Which folder something is in. A button with the folder's path; pressed,
// the folders as a tree (the library at the root, the one it is in open
// and marked), a box to find one by name, and "+" on any folder to make a
// new one inside it and put the thing there. On a phone it is a sheet.

type Props = { value: string | null; onPick: (id: string | null) => void; className?: string }

const pathOf = (tree: ReturnType<typeof useFolderTree>, id: string | null) =>
  id ? crumbsOf(tree, id).map((c) => c.name).join(' / ') || 'a folder' : 'top of the library'

export function FolderPick({ value, onPick, className = '' }: Props) {
  const tree = useFolderTree()
  const narrow = useNarrow()
  const btn = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = () => {
    setOpen(false)
    btn.current?.focus()
  }
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`field has-arrow folder-pick ${className}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="pick a folder"
        onClick={() => setOpen((o) => !o)}
      >
        <FolderIcon scale={1} />
        <span className="min-w-0 flex-1 truncate text-left">{pathOf(tree, value)}</span>
      </button>
      {open &&
        createPortal(
          <FolderPop
            anchor={btn.current}
            sheet={narrow}
            value={value}
            onPick={(id) => {
              close()
              if (id !== value) onPick(id)
            }}
            onClose={close}
          />,
          document.body,
        )}
    </>
  )
}

function FolderPop({ anchor, sheet, value, onPick, onClose }: { anchor: HTMLElement | null; sheet: boolean; value: string | null; onPick: (id: string | null) => void; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<CSSProperties>({ visibility: 'hidden' })
  // Under the button, or above it when there is no room below (it then
  // grows upwards as folders open). Kept on screen sideways.
  useLayoutEffect(() => {
    if (sheet || !anchor || !box.current) return setAt({})
    const a = anchor.getBoundingClientRect()
    const r = box.current.getBoundingClientRect()
    const left = Math.max(8, Math.min(a.left, window.innerWidth - r.width - 8))
    const room = window.innerHeight - a.bottom - 12
    setAt(room >= Math.min(r.height, 320) ? { left, top: a.bottom + 4 } : { left, bottom: window.innerHeight - a.top + 4 })
  }, [anchor, sheet])
  // Focus once placed: a hidden box takes no focus. (On a phone, no
  // keyboard popping up over the sheet.)
  useEffect(() => {
    if (!sheet && at.visibility !== 'hidden') box.current?.querySelector('input')?.focus()
  }, [at, sheet])
  // Escape closes it wherever the focus is, and nothing behind it (the
  // ticket's modal, a dialog) closes too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || box.current?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  return (
    <>
      <div className={`folder-pop-scrim ${sheet ? 'dark' : ''}`} onClick={onClose} aria-hidden />
      <div ref={box} className={`folder-pop panel px-raised ${sheet ? 'sheet' : ''}`} style={at} role="dialog" aria-modal="true" aria-label="pick a folder">
        <FolderTree value={value} onPick={onPick} onCancel={onClose} autoFocus={false} />
      </div>
    </>
  )
}

/**
 * The folders to pick one from: a tree, a search box, "+" to make one. Used
 * by the picker's pop-up and, as it is, by the "move to folder" dialog.
 */
export function FolderTree({ value, onPick, onCancel, autoFocus = true }: { value: string | null; onPick: (id: string | null) => void; onCancel: () => void; autoFocus?: boolean }) {
  const tree = useFolderTree()
  const list = useRef<HTMLDivElement>(null)
  const [q, setQ] = useState('')
  // The folders around the one it is in start open.
  const [shown, setShown] = useState(() => new Set(crumbsOf(tree, value).slice(0, -1).map((c) => c.id)))
  // undefined: not making one; null: at the top; an id: inside that folder.
  const [making, setMaking] = useState<{ parent: string | null; name: string } | undefined>(undefined)
  const toggle = (id: string, on = !shown.has(id)) => {
    const next = new Set(shown)
    if (on) next.add(id)
    else next.delete(id)
    setShown(next)
  }
  const makeIn = (parent: string | null, name = '') => {
    setQ('')
    if (parent) toggle(parent, true)
    setMaking({ parent, name })
  }

  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [])

  // Arrows go from folder to folder, right opens one, left closes it; Escape
  // first stops making a folder, then closes. Nothing behind sees the keys.
  const onKey = (e: ReactKeyboardEvent) => {
    const rows = [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-pick]') ?? [])]
    const i = rows.indexOf(document.activeElement as HTMLButtonElement)
    const id = rows[i]?.dataset.pick
    if (e.key === 'Escape') {
      if (making) setMaking(undefined)
      else onCancel()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return
      rows[e.key === 'ArrowDown' ? (i + 1) % rows.length : i <= 0 ? rows.length - 1 : i - 1].focus()
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && id && id !== 'top' && !q) {
      toggle(id, e.key === 'ArrowRight')
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  const newRow = (parent: string | null, depth: number) =>
    making && making.parent === parent ? (
      <NewFolderRow
        key="new"
        parent={parent}
        depth={depth}
        initial={making.name}
        onMade={(id) => {
          setMaking(undefined)
          onPick(id)
        }}
        onCancel={() => setMaking(undefined)}
      />
    ) : null

  const row = (id: string | null, name: string, depth: number, kids: FolderNode[], open: boolean, hint?: string): ReactNode => (
    <div className="fp-row" style={{ paddingLeft: depth * 14 }} aria-current={value === id || undefined}>
      {id && kids.length > 0 ? (
        <button type="button" className="twist" aria-expanded={open} aria-label={`${open ? 'close' : 'open'} ${name}`} onClick={() => toggle(id)} tabIndex={-1}>
          <Twist open={open} />
        </button>
      ) : (
        <span className="twist pointer-events-none" aria-hidden />
      )}
      <button type="button" className="fp-name" data-pick={id ?? 'top'} onClick={() => onPick(id)} title={hint}>
        <FolderIcon scale={1} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {value === id && <span className="fp-here">here now</span>}
      </button>
      <button type="button" className="fp-add" onClick={() => makeIn(id)} title={`a new folder inside ${name}`} aria-label={`new folder inside ${name}`} tabIndex={-1}>
        +
      </button>
    </div>
  )

  const branch = (nodes: FolderNode[], depth: number): ReactNode[] =>
    nodes.map((n) => {
      const open = shown.has(n.id)
      return (
        <div key={n.id} role="treeitem" aria-expanded={n.children.length ? open : undefined}>
          {row(n.id, n.name, depth, n.children, open, n.path)}
          {open && (
            <div role="group">
              {newRow(n.id, depth + 1)}
              {branch(n.children, depth + 1)}
            </div>
          )}
        </div>
      )
    })

  const query = q.trim().toLowerCase()
  const found = query ? tree.flat.filter((f) => f.name.toLowerCase().includes(query)) : []
  const exact = found.some((f) => f.name.toLowerCase() === query)

  return (
    <div className="flex min-h-0 flex-col gap-2" onKeyDown={onKey}>
      <div className="flex items-center gap-2">
        <input
          className="field min-w-0 flex-1"
          autoFocus={autoFocus}
          value={q}
          placeholder="find a folder"
          aria-label="find a folder"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            // No default: the focus goes back to the picker's button, which
            // the same Enter would press again.
            if (e.key !== 'Enter') return
            e.preventDefault()
            if (found.length === 1) onPick(found[0].id)
          }}
        />
        <button type="button" className="btn btn-sm" onClick={onCancel} aria-label="close">
          x
        </button>
      </div>
      <p className="dim m-0 truncate">
        now in: <span className="text-[color:var(--ink)]">{pathOf(tree, value)}</span>
      </p>
      <div ref={list} className="fp-list" role="tree" aria-label="folders">
        {query ? (
          <>
            {found.length === 0 && <p className="dim m-0">&gt; no folder called that.</p>}
            {found.map((f) => (
              <div key={f.id}>{row(f.id, f.path, 0, [], false, f.path)}</div>
            ))}
            {found.length > 0 && (
              <p className="dim m-0 px-1">
                {found.length === 1 ? 'enter picks it' : `${found.length} folders`}
              </p>
            )}
            {!exact && (
              <button type="button" className="link-btn self-start" onClick={() => makeIn(null, q.trim())}>
                + new folder "{q.trim()}" at the top
              </button>
            )}
          </>
        ) : (
          <div role="treeitem" aria-expanded>
            {row(null, 'library', 0, tree.roots, true, 'the top of the library: in no folder')}
            <div role="group">
              {newRow(null, 1)}
              {branch(tree.roots, 1)}
            </div>
          </div>
        )}
      </div>
      {!query && !making && (
        <button type="button" className="link-btn self-start" onClick={() => makeIn(null)}>
          + new folder at the top
        </button>
      )}
    </div>
  )
}

function NewFolderRow({ parent, depth, initial, onMade, onCancel }: { parent: string | null; depth: number; initial: string; onMade: (id: string) => void; onCancel: () => void }) {
  const [name, setName] = useState(initial)
  const qc = useQueryClient()
  const refresh = useRefreshLibrary()
  const make = useMutation({
    mutationFn: () => api.createFolder(name.trim(), parent),
    onSuccess: (f) => {
      // In the list at once, so the picker can show it before the refetch.
      qc.setQueryData<Folder[]>(['folders'], (old) => old && [...old, f])
      refresh()
      log('ok', `folder "${f.name}" made`)
      onMade(f.id)
    },
    onError: (e) => log('err', errorText(e)),
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (name.trim()) make.mutate()
  }
  return (
    <form className="fp-row fp-new" style={{ paddingLeft: depth * 14 }} onSubmit={submit}>
      <span className="twist pointer-events-none" aria-hidden />
      <input className="field min-w-0 flex-1" autoFocus value={name} maxLength={60} placeholder="name of the new folder" aria-label="name of the new folder" onChange={(e) => setName(e.target.value)} />
      <button type="submit" className="btn btn-sm btn-accent" disabled={!name.trim() || make.isPending}>
        make
      </button>
      <button type="button" className="btn btn-sm" onClick={onCancel} aria-label="cancel">
        x
      </button>
    </form>
  )
}
