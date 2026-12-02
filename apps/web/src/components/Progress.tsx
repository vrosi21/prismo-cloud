import { useState, type CSSProperties } from 'react'
import type { Item } from '../api'
import { useItemChanges } from '../lib/items'
import { useTypes, typeOf } from '../lib/types'
import { stepCount, useFamily } from '../lib/family'

// How far along something is, as a bar under its card: on the calendar,
// the pinboards, in folders and on boards alike. Shown when the item has a
// progress, or when its type shows one by default (projects).

type Shown = Pick<Item, 'id' | 'progress' | 'tags' | 'parent_id'>

/**
 * The progress to show for an item: its own; else, with steps, how many of
 * them are done; else 0 when its type shows a bar anyway (projects). A step
 * shows none: its parent's bar says how the whole goes.
 */
export function useProgressOf() {
  const types = useTypes()
  const family = useFamily()
  return (it: Shown): number | null => {
    if (it.progress !== null && it.progress !== undefined) return it.progress
    const { done, total } = stepCount(family.stepsOf(it.id))
    if (total) return Math.round((done / total) * 100)
    if (family.parentOf(it)) return null
    const key = typeOf(it)
    return key && types.get(key)?.progress ? 0 : null
  }
}

export function ProgressBar({ value, label = true, steps }: { value: number; label?: boolean; steps?: string }) {
  return (
    <span className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} title={`${value}% done`}>
      <span className="progress-track">
        <span className="progress-fill" style={{ width: `${value}%` } as CSSProperties} />
      </span>
      {label && steps && (
        <span className="progress-num" title="steps done">
          {steps}
        </span>
      )}
      {label && <span className="progress-num">{value}%</span>}
    </span>
  )
}

/** The bar of an item, if it shows one. */
export function ItemProgress({ it, label = true }: { it: Shown; label?: boolean }) {
  const progressOf = useProgressOf()
  const family = useFamily()
  const p = progressOf(it)
  if (p === null) return null
  const { done, total } = stepCount(family.stepsOf(it.id))
  return <ProgressBar value={p} label={label} steps={total ? `${done}/${total}` : undefined} />
}

const STEPS = [0, 10, 25, 50, 75, 90, 100]

/** Set an item's progress: a slider, a few steps to press, or none. */
export function ProgressPicker({ it }: { it: Item }) {
  const { update } = useItemChanges()
  const progressOf = useProgressOf()
  const value = progressOf(it)
  // While the slider is dragged only the number moves; one save on release.
  const [drag, setDrag] = useState<number | null>(null)
  const set = (progress: number | null) => {
    setDrag(null)
    if (progress !== it.progress) update.mutate({ id: it.id, change: { progress } })
  }
  const shown = drag ?? value
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={shown ?? 0}
          aria-label="progress"
          className="progress-range"
          onChange={(e) => setDrag(Number(e.target.value))}
          onPointerUp={() => drag !== null && set(drag)}
          onKeyUp={() => drag !== null && set(drag)}
        />
        <span className="progress-num">{shown === null ? 'none' : `${shown}%`}</span>
      </div>
      <div className="flex flex-wrap gap-1">
        {STEPS.map((s) => (
          <button key={s} type="button" className="chip" aria-pressed={value === s} onClick={() => set(s)}>
            {s}%
          </button>
        ))}
        {it.progress !== null && (
          <button type="button" className="chip" onClick={() => set(null)} title="no progress of its own (its type's default, if any)">
            none
          </button>
        )}
      </div>
    </div>
  )
}
