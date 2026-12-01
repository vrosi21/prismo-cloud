import type { CSSProperties } from 'react'
import { useFacetColors } from '../lib/types'

/**
 * A "key:value" tag as a chip: "rf" for course:rf, filled in the course's
 * own colour, its border in the calendar's (every DSAI course shares it).
 */
export function FacetChip({ tag, calendar, showKey = false }: { tag: string; calendar: string | null; showKey?: boolean }) {
  const colorOf = useFacetColors()
  const { color, border } = colorOf(calendar, tag)
  const value = tag.slice(tag.indexOf(':') + 1)
  return (
    <span
      className="facet-chip"
      style={{ '--fc': `var(--c${color})`, '--fb': border ? `var(--c${border})` : 'var(--line)' } as CSSProperties}
      title={`${tag}${calendar ? ` · ${calendar}` : ''}`}
    >
      {showKey ? tag : value}
    </span>
  )
}
