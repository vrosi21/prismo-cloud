import { useCallback, useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Item, type ItemType, type TypeStyle } from '../api'
import { NONE, topsOf } from './categories'
import { useCalendars } from './calendars'
import { useItems } from './items'

// Types of tickets (deadline, call, exam...): the owner makes and changes
// them (/v1/types). An item has one through its tag "type:<key>"; the type
// says its colour, how its card is drawn and which notebook chapter its
// notes go under. A ticket can set its own colour (item.color) and its own
// style (the hidden tag "style:<x>") instead of its type's.

export const STYLES: { id: TypeStyle; label: string }[] = [
  { id: 'bar', label: 'bar' },
  { id: 'fill', label: 'fill' },
  { id: 'outline', label: 'outline' },
  { id: 'underline', label: 'underline' },
  { id: 'dot', label: 'dot' },
]

export function useTypes() {
  const { data = [] } = useQuery({ queryKey: ['types'], queryFn: api.types, staleTime: 60_000 })
  return useMemo(() => new Map(data.map((t) => [t.key, t])), [data])
}

export function useSaveType() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (t: ItemType) => api.putType(t),
    onSettled: () => qc.invalidateQueries({ queryKey: ['types'] }),
  })
}

export function useDeleteType() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (key: string) => api.deleteType(key),
    onSettled: () => qc.invalidateQueries({ queryKey: ['types'] }),
  })
}

/** The type key of an item ("lab" for "type:lab"), or null. */
export const typeOf = (it: Pick<Item, 'tags'>) => (it.tags ?? []).find((t) => t.startsWith('type:'))?.slice(5) ?? null

/** The style the ticket sets for itself ("style:fill"), or null for its type's. */
export const ownStyleOf = (it: Pick<Item, 'tags'>) => ((it.tags ?? []).find((t) => t.startsWith('style:'))?.slice(6) as TypeStyle | undefined) ?? null

/** The tags with this type (null: none), keeping the rest. */
export const withType = (tags: string[], key: string | null) => [...tags.filter((t) => !t.startsWith('type:')), ...(key ? [`type:${key}`] : [])]
export const withStyle = (tags: string[], style: TypeStyle | null) => [...tags.filter((t) => !t.startsWith('style:')), ...(style ? [`style:${style}`] : [])]

/** A key for a new type from its name: "Lab call" -> "lab-call". */
export const keyFromName = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)

export interface Look {
  /** 1..6, or null for the theme's accent. */
  color: number | null
  style: TypeStyle
  type: ItemType | null
  /** The calendar it is in: its tag and the name to show. */
  calendar: { tag: string; name: string; color: number | null } | null
}

/**
 * How a ticket looks. Its colour, first that says one: the ticket's own,
 * its calendar's colour for its type, the type's, the calendar's. Its
 * style: its own, else its type's, else a bar.
 */
export function useLookOf() {
  const types = useTypes()
  const cals = useCalendars()
  return useCallback(
    (it: Pick<Item, 'tags' | 'color'>): Look => {
      const key = typeOf(it)
      const type = key ? (types.get(key) ?? null) : null
      const top = topsOf(it).find((t) => t !== NONE) ?? null
      const cal = top ? cals.get(top) : undefined
      const color = it.color ?? (key ? cal?.tag_colors?.[`type:${key}`] : undefined) ?? type?.color ?? cal?.color ?? null
      return {
        color,
        style: ownStyleOf(it) ?? type?.style ?? 'bar',
        type,
        calendar: top ? { tag: top, name: cal?.name || top, color: cal?.color ?? null } : null,
      }
    },
    [types, cals],
  )
}

/** Colours of notebook chapters, by the chapter name of the type they are for. */
export function useChapterColors(): Record<string, number> {
  const types = useTypes()
  return useMemo(() => {
    const out: Record<string, number> = {}
    for (const t of types.values()) if (t.chapter && t.color && !out[t.chapter.toLowerCase()]) out[t.chapter.toLowerCase()] = t.color
    return out
  }, [types])
}

/**
 * The colour of a "key:value" tag inside a calendar (a course in DSAI): the
 * calendar's own setting ("colours by tag" in its edit sheet), else one by
 * the tag's place among its siblings, so each course has its own. The
 * border is the calendar's colour: every DSAI course shares it.
 */
export function useFacetColors() {
  const cals = useCalendars()
  const { data: items = [] } = useItems({})
  const siblings = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const it of items) {
      const top = topsOf(it).find((t) => t !== NONE)
      if (!top) continue
      for (const t of it.tags ?? []) {
        if (!t.includes(':') || t.startsWith('pin:') || t.startsWith('gid:') || t.startsWith('style:') || t.startsWith('type:')) continue
        const key = `${top}|${t.slice(0, t.indexOf(':'))}`
        const list = m.get(key) ?? []
        if (!list.includes(t)) m.set(key, [...list, t])
      }
    }
    for (const list of m.values()) list.sort()
    return m
  }, [items])
  return useCallback(
    (calendar: string | null, tag: string): { color: number; border: number | null } => {
      const cal = calendar ? cals.get(calendar) : undefined
      const own = cal?.tag_colors?.[tag]
      const list = calendar ? (siblings.get(`${calendar}|${tag.slice(0, tag.indexOf(':'))}`) ?? []) : []
      const at = Math.max(0, list.indexOf(tag))
      return { color: own ?? (at % 6) + 1, border: cal?.color ?? null }
    },
    [cals, siblings],
  )
}
