import { lazy, Suspense, useEffect, useState } from 'react'
import { useNarrow } from '../lib/narrow'
import { useQueryClient } from '@tanstack/react-query'
import type { Item } from '../api'
import { importBundle, readBundle } from '../lib/bundle'
import { short } from '../lib/days'
import { lookout, openItem, openOnLookout, titleOf, useItem, useItemChanges, useItems, useOwnCardCount, useWholeItem } from '../lib/items'
import { errorText, log } from '../lib/log'
import { useFolderTree } from '../lib/queries'
import { useContentSaver } from '../lib/saver'
import { useStore } from '../lib/store'
import { ConflictBar, Notes, SaveNote } from './ItemPanel'
import { Boundary } from './Boundary'
import { BundlePrompt } from './BundlePrompt'
import { FolderPick } from './FolderPick'
import { LookoutTree } from './LookoutTree'
import { SideSection } from './SideSection'
import { useItemEntries } from './Menus'
import { openMenu } from '../lib/menu'
import { openReader } from '../lib/reading'
import { Pinned, usePinboards } from './Pinned'
import { Ledger } from './Ledger'
import { FOLDER, FolderView, folderKey } from './FolderView'

/** What the lookout shows for the ledger instead of an item. */
export const LEDGER = 'ledger'
/** The lookout value of one pinboard: "pins:dsai". */
export const PINS = 'pins:'
import { Cube, KindIcon } from './sprites'

const Board = lazy(() => import('./Board'))

// The lookout wall: notebooks and boards. The list on the left (search,
// pinboards, folders), the one open on the right, as big as the wall. New
// ones and imports go into the folder open on the right, else the top of
// the library, so they also show up there among the files.

export function LookoutWall() {
  const open = useStore(lookout)
  const boards = usePinboards()
  const narrow = useNarrow()
  // On a phone the list is a drawer; opening anything from it closes it.
  const [browse, setBrowse] = useState(false)
  useEffect(() => setBrowse(false), [open])
  const [q, setQ] = useState('')
  const tree = useFolderTree()
  const { create } = useItemChanges()
  const { data: list = [], isPending } = useItems({ kind: 'notebook,board', q: q.trim() || undefined })

  // The folder open on the right, if it still exists.
  const openFolder = open?.startsWith(FOLDER) ? open.slice(FOLDER.length) || null : null
  const openPage = open && !open.startsWith(FOLDER) && !open.startsWith(PINS) && open !== LEDGER ? list.find((it) => it.id === open) : undefined
  const near = openFolder ?? openPage?.collection_id ?? null
  const into = near && tree.byId.has(near) ? near : null
  const where = into ? `in ${tree.byId.get(into)?.path}` : 'at the top of the library'
  const qc = useQueryClient()
  const itemEntries = useItemEntries()
  const [importing, setImporting] = useState<string | null>(null)
  const [asking, setAsking] = useState(false)
  const runImport = async (file: File) => {
    try {
      const bundle = readBundle(await file.text())
      setImporting('0%')
      const boards = await importBundle(bundle, into, (n, total) => setImporting(`${Math.round((n / total) * 100)}%`))
      log('ok', `added ${bundle.items.length} items from ${file.name}`)
      if (boards[0]) lookout.set(boards[0])
    } catch (e) {
      log('err', `import stopped: ${errorText(e)}`)
    } finally {
      setImporting(null)
      void qc.invalidateQueries({ queryKey: ['items'] })
    }
  }
  const make = (kind: 'notebook' | 'board') =>
    create.mutate({ item: { kind, title: '', collection_id: into } }, { onSuccess: (it) => openOnLookout(it.id) })

  return (
    <section className="lookout" aria-label="lookout wall: notebooks and boards">
      {narrow && browse && <div className="sheet-scrim" onClick={() => setBrowse(false)} aria-hidden />}
      <aside className={`lookout-side panel px ${narrow ? `drawer ${browse ? 'open' : ''}` : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="uppercase">notebooks &amp; boards</h2>
          {narrow && (
            <button type="button" className="btn btn-sm" onClick={() => setBrowse(false)} aria-label="close">
              x
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-sm btn-accent" disabled={create.isPending} onClick={() => make('notebook')} title={`a new notebook ${where}`}>
            + notebook
          </button>
          <button type="button" className="btn btn-sm btn-accent" disabled={create.isPending} onClick={() => make('board')} title={`a new board ${where}`}>
            + board
          </button>
          <label className="btn btn-sm cursor-pointer" title="add a Prismo bundle (.json): items, links and boards in one file" aria-disabled={importing !== null}>
            {importing ?? 'import'}
            <input
              type="file"
              accept=".json,application/json"
              hidden
              disabled={importing !== null}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) void runImport(file)
              }}
            />
          </label>
          <button type="button" className="btn btn-sm" aria-pressed={asking} onClick={() => setAsking(true)} title="instructions for a Claude session to write a file for import">
            prompt
          </button>
          <button type="button" className="btn btn-sm" aria-pressed={open === LEDGER} onClick={() => lookout.set(LEDGER)} title="what claude sessions changed">
            ledger
          </button>
        </div>
        {asking && <BundlePrompt onClose={() => setAsking(false)} />}
        <input className="field" placeholder="find in titles and text" value={q} onChange={(e) => setQ(e.target.value)} aria-label="find" />
        {isPending && <Cube size={32} label="loading" />}
        {!isPending && q.trim() ? (
          <ul className="lookout-list">
            {list.length === 0 && <p className="dim">&gt; nothing matches.</p>}
            {list.map((it) => (
              <li key={it.id}>
                <button
                  type="button"
                  className="lookout-row"
                  aria-current={open === it.id || undefined}
                  onClick={() => lookout.set(it.id)}
                  onContextMenu={(e) => openMenu(e, itemEntries(it))}
                  data-nav-item
                >
                  <KindIcon kind={it.kind} />
                  <span className="min-w-0 flex-1 truncate">{titleOf(it)}</span>
                  <span className="dim shrink-0 text-[length:calc(16px*var(--ft))]">{when(it.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          !isPending && (
            <div className="lookout-list">
              <SideSection id="pinboards" title="pinboards" count={boards.length}>
                <ul className="flex flex-col">
                  <li>
                    <button type="button" className="lookout-row" aria-current={open === null || undefined} onClick={() => lookout.set(null)} data-nav-item>
                      <span className="min-w-0 flex-1 truncate">all pins</span>
                      <span className="dim text-[length:calc(15px*var(--ft))]">{boards.reduce((n, [, c]) => n + c, 0)}</span>
                    </button>
                  </li>
                  {boards.map(([b, n]) => (
                    <li key={b}>
                      <button type="button" className="lookout-row" aria-current={open === `${PINS}${b}` || undefined} onClick={() => lookout.set(`${PINS}${b}`)} data-nav-item>
                        <span className="min-w-0 flex-1 truncate">{b}</span>
                        <span className="dim text-[length:calc(15px*var(--ft))]">{n}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </SideSection>
              <LookoutTree items={list} open={open} onOpenFolder={(id) => lookout.set(folderKey(id))} when={when} />
            </div>
          )
        )}
      </aside>

      <div className="lookout-main">
        {narrow && (
          <div className="lookout-bar panel px">
            <button type="button" className="btn btn-sm" aria-expanded={browse} onClick={() => setBrowse(true)}>
              browse
            </button>
            <span className="min-w-0 flex-1 truncate">
              {open === LEDGER ? 'ledger' : open?.startsWith(FOLDER) ? 'folder' : open?.startsWith(PINS) ? `pinboard ${open.slice(PINS.length)}` : open ? '' : 'all pins'}
            </span>
            <button type="button" className="btn btn-sm btn-accent" disabled={create.isPending} onClick={() => make('notebook')}>
              + notebook
            </button>
          </div>
        )}
        {open === LEDGER ? (
          <Ledger />
        ) : open?.startsWith(PINS) ? (
          <Pinned key={open} board={open.slice(PINS.length)} />
        ) : open?.startsWith(FOLDER) ? (
          <FolderView key={open} id={open.slice(FOLDER.length) || null} />
        ) : open ? (
          <Page key={open} id={open} />
        ) : (
          <Pinned />
        )}
      </div>
    </section>
  )
}

function when(at: string) {
  const d = new Date(at)
  const today = new Date()
  return d.toDateString() === today.toDateString() ? d.toTimeString().slice(0, 5) : short(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)
}

function Page({ id }: { id: string }) {
  const { data: item, isPending, isError } = useItem(id)
  if (isPending) return <Cube size={48} label="loading" />
  if (isError || !item || item.deleted_at)
    return (
      <div className="panel px-raised lookout-empty">
        <p>&gt; this one is gone (or in the trash).</p>
        <button type="button" className="btn btn-sm" onClick={() => lookout.set(null)}>
          close
        </button>
      </div>
    )
  return (
    <div className="lookout-page panel px-raised">
      <PageHead item={item} />
      {item.kind === 'board' ? <BoardBody item={item} /> : <Notes item={item} compact={false} />}
    </div>
  )
}

function PageHead({ item }: { item: Item }) {
  const { update } = useItemChanges()
  const whole = useWholeItem()
  const cards = useOwnCardCount(item)
  const [asking, setAsking] = useState(false)
  const [title, setTitle] = useState(item.title)
  useEffect(() => setTitle(item.title), [item.title])
  const save = () => {
    const t = title.trim()
    if (t !== item.title && (t || (item.kind !== 'task' && item.kind !== 'event'))) update.mutate({ id: item.id, change: { title: t } })
  }
  const toTrash = (withCards: boolean) => {
    lookout.set(null)
    void whole.trash(item, withCards)
  }
  return (
    <div className="lookout-head">
      <input
        className="lookout-title"
        value={title}
        placeholder={`untitled ${item.kind}`}
        maxLength={200}
        aria-label="title"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
      />
      <div className="flex flex-wrap items-center gap-3">
        <span className="kind-tag" data-kind={item.kind}>
          {item.kind}
        </span>
        <span className="dim">in</span>
        <span title={cards ? `its ${cards} cards in the same folder move along` : undefined}>
          <FolderPick value={item.collection_id} onPick={(to) => to !== item.collection_id && void whole.move(item, to)} className="!w-auto max-w-[260px]" />
        </span>
        {item.date && <span className="dim">· {short(item.date)}</span>}
        {(item.links?.length ?? 0) > 0 && <span className="dim">· {item.links!.length} linked</span>}
        <span className="flex-1" />
        {item.kind === 'notebook' && (
          <button type="button" className="btn btn-sm btn-accent" onClick={() => openReader(item.id)} title="read it on the whole screen, in a font for reading">
            read
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={() => openItem.set(item.id)} title="day, colour, tags, links...">
          details
        </button>
        {asking ? (
          <span className="flex flex-wrap items-center gap-2">
            <span className="dim">trash:</span>
            <button type="button" className="btn btn-sm btn-accent" onClick={() => toTrash(true)}>
              board + its {cards} cards
            </button>
            <button type="button" className="btn btn-sm" onClick={() => toTrash(false)}>
              board only
            </button>
            <button type="button" className="btn btn-sm" onClick={() => setAsking(false)}>
              keep
            </button>
          </span>
        ) : (
          <button type="button" className="btn btn-sm" onClick={() => (cards > 0 ? setAsking(true) : toTrash(false))} title="to the trash; the library's trash gives it back">
            trash
          </button>
        )}
        <button type="button" className="btn btn-sm" onClick={() => lookout.set(null)} aria-label="close">
          x
        </button>
      </div>
    </div>
  )
}

function BoardBody({ item }: { item: Item }) {
  const saver = useContentSaver(item, 'canvas', 600)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <SaveNote state={saver.state} />
      {saver.conflict && <ConflictBar onMine={saver.keepMine} onTheirs={saver.takeTheirs} />}
      <Boundary what="board">
        <Suspense fallback={<Cube size={40} label="loading the board" />}>
          <Board canvas={saver.value} onChange={saver.change} board={item} />
        </Suspense>
      </Boundary>
    </div>
  )
}
