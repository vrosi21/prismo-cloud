import type { Item } from '../api'
import { titleOf, useItems } from './items'

// Steps: a ticket can sit under another one (parent_id), like the steps of
// a project. Worked out once per list of every item the app has, so the
// many cards that ask cost nothing more.

export interface Family {
  /** The steps of a ticket, soonest first, undated last. */
  stepsOf: (id: string) => Item[]
  /** The ticket it is a step of, if that is still there. */
  parentOf: (it: Pick<Item, 'parent_id'>) => Item | undefined
  /** It and every step below it, for keeping a parent out of its own steps. */
  below: (id: string) => Set<string>
}

const when = (it: Item) => (it.date ? `${it.date} ${it.time ?? '99'}` : '~')

function familyOf(all: Item[]): Family {
  const byId = new Map(all.map((it) => [it.id, it]))
  const steps = new Map<string, Item[]>()
  for (const it of all) {
    if (it.parent_id && byId.has(it.parent_id)) steps.set(it.parent_id, [...(steps.get(it.parent_id) ?? []), it])
  }
  // Plain order, not localeCompare: that puts "~" (no day) before digits.
  const order = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0)
  for (const list of steps.values()) list.sort((a, b) => order(when(a), when(b)) || titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true }))
  const stepsOf = (id: string) => steps.get(id) ?? []
  return {
    stepsOf,
    parentOf: (it) => (it.parent_id ? byId.get(it.parent_id) : undefined),
    below: (id) => {
      const out = new Set<string>()
      const walk = (x: string) => {
        if (out.has(x)) return
        out.add(x)
        stepsOf(x).forEach((s) => walk(s.id))
      }
      walk(id)
      return out
    },
  }
}

const cache = new WeakMap<Item[], Family>()
const EMPTY: Item[] = []

export function useFamily(): Family {
  const { data = EMPTY } = useItems({})
  let f = cache.get(data)
  if (!f) {
    f = familyOf(data)
    cache.set(data, f)
  }
  return f
}

/** How many of a ticket's steps are done, and of how many. */
export function stepCount(steps: Item[]): { done: number; total: number } {
  return { done: steps.filter((s) => s.status === 'done').length, total: steps.length }
}
