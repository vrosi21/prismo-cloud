import type { Item, ItemType } from '../api'
import { DAYS, MONTHS, parse, weekday, type Occurrence } from './days'

// Notes for a ticket live in a notebook, as Markdown:
//
//   ## Labs                          <- a chapter: the type's chapter name
//   ### thu 3 dec 2026 · rf lab      <- an entry: one appearance
//   what was done, questions, ...
//
// A repeating ticket shares one notebook: an entry per appearance. Which
// notebook: one linked to the ticket (the DSAI course notebooks are), else
// the notebook of its course (course:<x>), else a new one made with the
// first words written. Nothing is added to a notebook until something is.

/** The chapter a ticket's notes go under: its type's, else "Notes". */
export const chapterFor = (type: ItemType | null) => type?.chapter || (type ? `${type.name[0].toUpperCase()}${type.name.slice(1)}` : 'Notes')

/** The heading of an appearance's entry: "thu 3 dec 2026 · rf lab". */
export function entryFor(item: Pick<Item, 'title' | 'kind'>, o: Occurrence | null): string {
  const title = (o?.item.title ?? item.title) || `untitled ${item.kind}`
  if (!o) return title
  const d = parse(o.date)
  return `${DAYS[weekday(d)].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()} · ${title}`
}

const level = (line: string) => /^(#{1,6}) /.exec(line)?.[1].length ?? 0

/** Where a chapter and an entry are: line numbers, -1 when missing. */
function find(lines: string[], chapter: string, entry: string) {
  let ch = -1
  let chEnd = lines.length
  for (let i = 0; i < lines.length; i++) {
    const l = level(lines[i])
    if (ch < 0 && l === 2 && lines[i].slice(3).trim().toLowerCase() === chapter.toLowerCase()) ch = i
    else if (ch >= 0 && l > 0 && l <= 2) {
      chEnd = i
      break
    }
  }
  let en = -1
  let enEnd = chEnd
  if (ch >= 0) {
    for (let i = ch + 1; i < chEnd; i++) {
      const l = level(lines[i])
      if (en < 0 && l === 3 && lines[i].slice(4).trim() === entry) en = i
      else if (en >= 0 && l > 0 && l <= 3) {
        enEnd = i
        break
      }
    }
  }
  return { ch, chEnd, en, enEnd }
}

const trimBlank = (lines: string[]) => {
  let a = 0
  let b = lines.length
  while (a < b && !lines[a].trim()) a++
  while (b > a && !lines[b - 1].trim()) b--
  return lines.slice(a, b)
}

/** The text of an entry ("" when there is none). */
export function readEntry(md: string, chapter: string, entry: string): string {
  const lines = md.split('\n')
  const { en, enEnd } = find(lines, chapter, entry)
  return en < 0 ? '' : trimBlank(lines.slice(en + 1, enEnd)).join('\n')
}

/**
 * The notebook with this entry's text put in: the entry replaced, or added
 * at the end of its chapter, the chapter added at the end of the notebook
 * if it is not there. An entry left empty is taken out again.
 */
export function writeEntry(md: string, chapter: string, entry: string, text: string): string {
  const body = trimBlank(text.split('\n'))
  const lines = md.split('\n')
  const { ch, chEnd, en, enEnd } = find(lines, chapter, entry)
  if (en >= 0) {
    const next = body.length ? [lines[en], ...body, ''] : []
    return trimBlank([...lines.slice(0, en), ...next, ...lines.slice(enEnd)]).join('\n') + '\n'
  }
  if (!body.length) return md
  const block = [`### ${entry}`, ...body, '']
  if (ch >= 0) {
    const head = trimBlank(lines.slice(0, chEnd))
    return trimBlank([...head, '', ...block, ...lines.slice(chEnd)]).join('\n') + '\n'
  }
  return trimBlank([...trimBlank(lines), '', `## ${chapter}`, '', ...block]).join('\n') + '\n'
}

/** The notebook a ticket's notes go to, if one is there already. */
export function notebookFor(item: Item, notebooks: Item[]): string | null {
  const linked = item.links?.find((l) => l.kind === 'notebook')
  if (linked) return linked.id
  const course = (item.tags ?? []).find((t) => t.startsWith('course:'))
  if (course) return notebooks.find((n) => (n.tags ?? []).includes(course))?.id ?? null
  return null
}
