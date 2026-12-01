import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { api, type Item, type ItemChange, type ItemKind, type ItemQuery, type ItemStatus } from '../api'
import { errorText, log } from './log'
import { turnTo } from './room'
import { WALLS } from './room'
import { createStore } from './store'
import { record, recordChange } from './history'

// Everything about items the walls share: what they are called, the queries,
// the changes, and which one is open where.

export const KINDS: { id: ItemKind; label: string }[] = [
  { id: 'task', label: 'task' },
  { id: 'event', label: 'event' },
  { id: 'notebook', label: 'notebook' },
  { id: 'board', label: 'board' },
]

export const STATUSES: { id: ItemStatus; label: string }[] = [
  { id: 'todo', label: 'to do' },
  { id: 'doing', label: 'doing' },
  { id: 'waiting', label: 'waiting' },
  { id: 'done', label: 'done' },
]

/** The JSON Canvas colours 1..6; each theme paints them (--c1..--c6). */
export const COLORS = [
  { id: 1, label: 'red' },
  { id: 2, label: 'orange' },
  { id: 3, label: 'yellow' },
  { id: 4, label: 'green' },
  { id: 5, label: 'cyan' },
  { id: 6, label: 'purple' },
]

export const titleOf = (it: Pick<Item, 'title' | 'kind'>) => it.title || `untitled ${it.kind}`

export const useItems = (q: ItemQuery, enabled = true) =>
  useQuery({ queryKey: ['items', 'list', q], queryFn: () => api.items(q), enabled })

export const useItem = (id: string | null) => useQuery({ queryKey: ['items', 'one', id], queryFn: () => api.item(id!), enabled: Boolean(id) })

// A change shows at once in every list on screen, before the server answers:
// dragging an event to another hour must not wait for a round trip. Body and
// canvas are left to the editors that own them.
function patchLists(qc: QueryClient, id: string, change: ItemChange) {
  const { body: _b, canvas: _c, version: _v, trashed, ...plain } = change
  qc.setQueriesData<Item[]>({ queryKey: ['items', 'list'] }, (list) =>
    list && trashed
      ? list.filter((it) => it.id !== id)
      : list?.map((it) => (it.id === id ? ({ ...it, ...plain } as Item) : it)),
  )
}

/** An item as the caches have it now: the full one if open, else from a list. */
function cached(qc: QueryClient, id: string): Item | undefined {
  const one = qc.getQueryData<Item>(['items', 'one', id])
  if (one) return one
  for (const [, list] of qc.getQueriesData<Item[]>({ queryKey: ['items', 'list'] })) {
    const hit = list?.find((it) => it.id === id)
    if (hit) return hit
  }
  return undefined
}

export function useItemChanges() {
  const qc = useQueryClient()
  const refresh = () => qc.invalidateQueries({ queryKey: ['items'] })
  const onError = (e: unknown) => log('err', errorText(e))
  return {
    create: useMutation({
      mutationFn: ({ item, linkFrom }: { item: ItemChange & { kind: ItemKind }; linkFrom?: string }) => api.createItem(item, linkFrom),
      onSuccess: (it) => {
        qc.setQueryData(['items', 'one', it.id], it)
        record({
          label: `made "${it.title || `untitled ${it.kind}`}"`,
          undo: () => api.trashItem(it.id),
          redo: () => api.updateItem(it.id, { trashed: false }),
        })
        void refresh()
      },
      onError,
    }),
    update: useMutation({
      mutationFn: ({ id, change }: { id: string; change: ItemChange }) => api.updateItem(id, change),
      onMutate: async ({ id, change }) => {
        // How it was, for undo: taken before the lists show the change.
        const before = cached(qc, id)
        await qc.cancelQueries({ queryKey: ['items', 'list'] })
        patchLists(qc, id, change)
        return { before }
      },
      onSuccess: (it, { change }, ctx) => {
        qc.setQueryData(['items', 'one', it.id], it)
        if (ctx?.before) recordChange(ctx.before, change)
      },
      onError,
      onSettled: refresh,
    }),
    trash: useMutation({
      mutationFn: (id: string) => api.trashItem(id),
      onMutate: (id) => {
        const before = cached(qc, id)
        patchLists(qc, id, { trashed: true })
        return { before }
      },
      onSuccess: (_, id, ctx) => {
        log('ok', 'moved to the trash')
        const name = ctx?.before ? `"${ctx.before.title || `untitled ${ctx.before.kind}`}"` : 'it'
        record({ label: `trashed ${name}`, undo: () => api.updateItem(id, { trashed: false }), redo: () => api.trashItem(id) })
      },
      onError,
      onSettled: refresh,
    }),
  }
}

/** The items a board shows as cards, in the order they are on it. */
export const cardIdsOf = (board: Pick<Item, 'canvas'>) =>
  (board.canvas?.nodes ?? []).flatMap((n) => (n.type === 'file' && n.file.startsWith('item/') ? [n.file.slice(5)] : []))

// A board's own cards are the ones in the same folder as the board (an
// import puts them there together). They move and go to the trash with it;
// a card brought over from another folder stays where it is.
const ownOf = (board: Item, cards: Item[]) => cards.filter((c) => c.id !== board.id && c.collection_id === board.collection_id)

async function ownCards(board: Item): Promise<Item[]> {
  if (board.kind !== 'board') return []
  // A board from a list comes without its canvas.
  const full = board.canvas ? board : await api.item(board.id)
  const ids = [...new Set(cardIdsOf(full))]
  return ids.length ? ownOf(full, await api.items({ ids })) : []
}

/** How many cards would go along with a board; 0 for anything else. */
export function useOwnCardCount(board: Item) {
  const ids = board.kind === 'board' ? cardIdsOf(board) : []
  const { data = [] } = useItems({ ids }, ids.length > 0)
  return ids.length ? ownOf(board, data).length : 0
}

/** Moving a notebook or a board to another folder, or to the trash; a board takes its own cards along. */
export function useWholeItem() {
  const qc = useQueryClient()
  const run = async (what: () => Promise<string>) => {
    try {
      log('ok', await what())
    } catch (e) {
      log('err', errorText(e))
    } finally {
      void qc.invalidateQueries({ queryKey: ['items'] })
    }
  }
  return {
    move: (it: Item, to: string | null) =>
      run(async () => {
        qc.setQueryData<Item>(['items', 'one', it.id], (old) => old && { ...old, collection_id: to })
        const cards = await ownCards(it)
        const all = [it, ...cards]
        await Promise.all(all.map((x) => api.updateItem(x.id, { collection_id: to })))
        record({
          label: `moved "${it.title || `untitled ${it.kind}`}" to another folder`,
          undo: () => Promise.all(all.map((x) => api.updateItem(x.id, { collection_id: x.collection_id }))),
          redo: () => Promise.all(all.map((x) => api.updateItem(x.id, { collection_id: to }))),
        })
        return cards.length ? `moved, with its ${cards.length} cards` : 'moved'
      }),
    trash: (it: Item, withCards: boolean) =>
      run(async () => {
        const cards = withCards ? await ownCards(it) : []
        const all = [...cards, it]
        await Promise.all(all.map((x) => api.trashItem(x.id)))
        record({
          label: `trashed "${it.title || `untitled ${it.kind}`}"`,
          undo: () => Promise.all(all.map((x) => api.updateItem(x.id, { trashed: false }))),
          redo: () => Promise.all(all.map((x) => api.trashItem(x.id))),
        })
        return cards.length ? `in the trash, with its ${cards.length} cards` : 'moved to the trash'
      }),
    /** Out of the trash; a board brings back its own cards that are in there too. */
    restore: (it: Item) =>
      run(async () => {
        const full = it.kind === 'board' ? await api.item(it.id) : it
        const ids = full.kind === 'board' ? [...new Set(cardIdsOf(full))] : []
        const cards = ids.length ? ownOf(full, await api.items({ ids, trashed: true })) : []
        await Promise.all([full, ...cards].map((x) => api.updateItem(x.id, { trashed: false })))
        return cards.length ? `restored, with its ${cards.length} cards` : 'restored'
      }),
  }
}

/** The item open in the side panel, whichever wall is faced. */
export const openItem = createStore<string | null>(null)
/** How the open item shows: to read (view) or to change (edit). Back to view when it closes. */
export const itemMode = createStore<'view' | 'edit'>('view')
export function openItemAs(id: string, mode: 'view' | 'edit' = 'view') {
  itemMode.set(mode)
  openItem.set(id)
}

/** The notebook or board open on the lookout wall. */
export const lookout = createStore<string | null>(null)

export function openOnLookout(id: string) {
  openItem.set(null)
  lookout.set(id)
  turnTo(WALLS.findIndex((w) => w.id === 'lookout'))
}

/** Open an item where it lives best: notebooks and boards on the lookout, the rest in the panel. */
export function openAnywhere(it: Pick<Item, 'id' | 'kind'>) {
  if (it.kind === 'notebook' || it.kind === 'board') openOnLookout(it.id)
  else openItem.set(it.id)
}
