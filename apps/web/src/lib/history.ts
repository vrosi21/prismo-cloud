import { api, type Item, type ItemChange } from '../api'
import { errorText, log } from './log'
import { createStore } from './store'

// Undo and redo for changes to tasks and events: moves, ticks, renames,
// what was made or trashed. Each change says how to take it back (undo)
// and how to do it again (redo). Ctrl+Z, Ctrl+Y (Ctrl+Shift+Z) and the
// arrows in the top bar run them (components/HistoryButtons.tsx).
// Not here: notebook text (its editor has its own undo) and a board's
// canvas (the board has its own).

export interface Entry {
  label: string
  undo: () => Promise<unknown>
  redo: () => Promise<unknown>
}

const LIMIT = 50
const past: Entry[] = []
const future: Entry[] = []

/** What the next undo and redo would do, for the buttons. */
export const historyState = createStore<{ undo: string | null; redo: string | null; busy: boolean }>({ undo: null, redo: null, busy: false })
const publish = (busy = false) => historyState.set({ undo: past.at(-1)?.label ?? null, redo: future.at(-1)?.label ?? null, busy })

let after: () => void = () => {}
/** What to do after an undo or redo: refetch the items. */
export const onHistoryDone = (f: () => void) => {
  after = f
}

export function record(e: Entry) {
  past.push(e)
  if (past.length > LIMIT) past.shift()
  future.length = 0
  publish()
}

async function run(from: Entry[], to: Entry[], how: 'undo' | 'redo') {
  const e = from.pop()
  if (!e || historyState.get().busy) {
    if (e) from.push(e)
    return
  }
  publish(true)
  try {
    await e[how]()
    to.push(e)
    log('ok', `${how === 'undo' ? 'undone' : 'redone'}: ${e.label}`)
  } catch (err) {
    log('err', `could not ${how} "${e.label}": ${errorText(err)}`)
  } finally {
    publish()
    after()
  }
}

export const undo = () => run(past, future, 'undo')
export const redo = () => run(future, past, 'redo')

/**
 * Everything about an item a change can touch, except its text and canvas:
 * what an undo puts back.
 */
export function snapshotOf(it: Item): ItemChange {
  return {
    title: it.title,
    collection_id: it.collection_id,
    ...(it.status ? { status: it.status } : {}),
    date: it.date,
    time: it.time,
    minutes: it.minutes,
    end_date: it.end_date,
    repeat: it.repeat,
    repeat_until: it.repeat_until,
    color: it.color,
    tags: it.tags,
    exceptions: it.exceptions ?? {},
    reminders: it.reminders ?? null,
    progress: it.progress ?? null,
    parent_id: it.parent_id ?? null,
  }
}

/** A few words for what a change did, for the buttons and the log. */
export function describe(it: Pick<Item, 'title' | 'kind'>, change: ItemChange): string {
  const name = `"${it.title || `untitled ${it.kind}`}"`
  if (change.trashed === true) return `trashed ${name}`
  if (change.trashed === false) return `restored ${name}`
  if (change.status === 'done') return `ticked off ${name}`
  if (change.status) return `${change.status} ${name}`
  if ('date' in change || 'time' in change || 'exceptions' in change) return `moved ${name}`
  if ('title' in change) return `renamed ${name}`
  if ('collection_id' in change) return `moved ${name} to another folder`
  if ('tags' in change) return `changed the tags of ${name}`
  if ('parent_id' in change) return change.parent_id ? `made ${name} a step` : `${name} is no longer a step`
  if ('progress' in change) return change.progress === null ? `cleared the progress of ${name}` : `set ${name} to ${change.progress}%`
  return `changed ${name}`
}

/** Record a change to one item, given how it was before. */
export function recordChange(before: Item, change: ItemChange) {
  const { body: _b, canvas: _c, version: _v, ...plain } = change
  if (Object.keys(plain).length === 0) return
  const back = snapshotOf(before)
  record({
    label: describe(before, plain),
    undo: () => api.updateItem(before.id, back),
    redo: () => api.updateItem(before.id, plain),
  })
}
