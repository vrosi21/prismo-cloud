import type { ListenPrefs } from '../reading'
import { mathWords } from './math'

// What a page says when read aloud: its blocks (headings, paragraphs, list
// items, code, formulas) in order, cut into sentences, each with what to
// say and where it sits on the page, to mark it and to start from a tap.
// Formulas are said in words or as "formula"; code is announced, read or
// skipped, as the reader set it.

/** A run of the said text and the page node it came from. */
export interface Piece {
  node: Node
  start: number
  end: number
  /** A formula or a line break: marked whole, not by letters. */
  atomic: boolean
}

export interface Segment {
  block: HTMLElement
  /** What is said. */
  text: string
  /** Where it sits in its block's said text. */
  from: number
  to: number
  pieces: Piece[]
  kind: 'text' | 'formula' | 'code'
  /** Quiet after it, in ms. */
  pause: number
}

const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE'])
const SKIP = new Set(['NAV', 'BUTTON', 'LABEL', 'INPUT', 'HR', 'IMG', 'svg'])
const isBlockMath = (el: Element) => el.getAttribute('data-type') === 'block-math'
const isInlineMath = (el: Element) => el.getAttribute('data-type') === 'inline-math'

/** The page's blocks, in reading order: list items, quotes and tables are opened up. */
export function blocksOf(root: Element): HTMLElement[] {
  const out: HTMLElement[] = []
  const walk = (el: Element) => {
    for (const c of Array.from(el.children)) {
      if (SKIP.has(c.tagName)) continue
      if (BLOCKS.has(c.tagName) || isBlockMath(c)) out.push(c as HTMLElement)
      else walk(c)
    }
  }
  walk(root)
  return out
}

const formulaWords = async (el: Element) => {
  const mathml = el.querySelector('math')?.outerHTML
  return mathml ? mathWords(mathml) : null
}

/** A block's text as said, and which page node each part came from. */
async function said(block: HTMLElement, p: ListenPrefs) {
  let text = ''
  const pieces: Piece[] = []
  const add = (s: string, node: Node, atomic: boolean) => {
    if (!s) return
    pieces.push({ node, start: text.length, end: text.length + s.length, atomic })
    text += s
  }
  const walk = async (n: Node): Promise<void> => {
    if (n.nodeType === Node.TEXT_NODE) return add(n.textContent ?? '', n, false)
    if (!(n instanceof Element) || SKIP.has(n.tagName)) return
    if (isInlineMath(n)) {
      if (p.inlineMath === 'skip') return
      const words = p.inlineMath === 'read' ? await formulaWords(n) : null
      return add(` ${words ?? 'formula'} `, n, true)
    }
    if (n.tagName === 'BR') return add(' ', n, true)
    for (const c of Array.from(n.childNodes)) await walk(c)
  }
  for (const c of Array.from(block.childNodes)) await walk(c)
  return { text, pieces }
}

const sentencer = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('en', { granularity: 'sentence' }) : null
const LONG = 260

/** Sentences as [from, to]; a long one is cut at commas, so a voice gets it in bites. */
function sentences(text: string): [number, number][] {
  const out: [number, number][] = []
  const parts = sentencer ? [...sentencer.segment(text)].map((s) => [s.index, s.index + s.segment.length] as [number, number]) : [[0, text.length] as [number, number]]
  for (let [a, b] of parts) {
    while (b - a > LONG) {
      const cut = text.lastIndexOf(', ', a + LONG)
      const space = text.indexOf(' ', a + LONG)
      const at = cut > a + 40 ? cut + 2 : space > 0 && space < b ? space + 1 : b
      out.push([a, at])
      a = at
    }
    out.push([a, b])
  }
  // Trimmed, and the empty ones left out.
  return out
    .map(([a, b]): [number, number] => {
      const s = text.slice(a, b)
      return [a + (s.length - s.trimStart().length), b - (s.length - s.trimEnd().length)]
    })
    .filter(([a, b]) => b > a && /[\p{L}\p{N}]/u.test(text.slice(a, b)))
}

/** Everything the page says, in order. */
export async function segmentsOf(root: Element, p: ListenPrefs): Promise<Segment[]> {
  const out: Segment[] = []
  for (const block of blocksOf(root)) {
    const whole = (text: string, kind: Segment['kind'], pause: number) => out.push({ block, text, from: 0, to: 0, pieces: [], kind, pause })
    if (isBlockMath(block)) {
      if (p.blockMath === 'skip') continue
      const words = p.blockMath === 'read' ? await formulaWords(block) : null
      whole(words ?? 'Formula.', 'formula', words ? 300 : 2000)
      continue
    }
    if (block.tagName === 'PRE') {
      if (p.code === 'skip') continue
      const lines = (block.textContent ?? '').split('\n').filter((l) => l.trim())
      if (p.code === 'read') lines.forEach((l) => whole(l.trim(), 'code', 150))
      else whole(`Code block, ${lines.length} ${lines.length === 1 ? 'line' : 'lines'}.`, 'code', 600)
      continue
    }
    const { text, pieces } = await said(block, p)
    const heading = /^H\d$/.test(block.tagName)
    const runs = sentences(text)
    runs.forEach(([from, to], i) =>
      out.push({ block, text: text.slice(from, to), from, to, pieces, kind: 'text', pause: heading && i === runs.length - 1 ? 350 : 0 }),
    )
  }
  return out
}

/** The page range of [from, to) in a segment's block, to mark it. */
export function rangeOf(seg: Segment, from = seg.from, to = seg.to): Range | null {
  const r = document.createRange()
  if (!seg.pieces.length) {
    r.selectNodeContents(seg.block)
    return r
  }
  const first = seg.pieces.find((x) => from < x.end)
  const last = [...seg.pieces].reverse().find((x) => to > x.start)
  if (!first || !last || !first.node.isConnected || !last.node.isConnected) return null
  if (first.atomic) r.setStartBefore(first.node)
  else r.setStart(first.node, Math.max(0, Math.min(first.end - first.start, from - first.start)))
  if (last.atomic) r.setEndAfter(last.node)
  else r.setEnd(last.node, Math.max(0, Math.min(last.end - last.start, to - last.start)))
  return r
}

/** Which segment a tap at (x, y) on the page falls in, or -1. */
export function segmentAt(segs: Segment[], target: Element, x: number, y: number): number {
  const first = segs.findIndex((s) => s.block.contains(target))
  if (first < 0) return -1
  const block = segs[first].block
  // Where in the text the tap was, when the browser can tell.
  type Caret = { offsetNode: Node; offset: number }
  const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => Caret | null }
  let node: Node | null = null
  let offset = 0
  const pos = doc.caretPositionFromPoint?.(x, y)
  if (pos) {
    node = pos.offsetNode
    offset = pos.offset
  } else {
    const r = document.caretRangeFromPoint?.(x, y)
    if (r) {
      node = r.startContainer
      offset = r.startOffset
    }
  }
  if (!node) return first
  const piece = segs[first].pieces.find((pc) => pc.node === node || pc.node.contains(node))
  if (!piece) return first
  const at = piece.atomic ? piece.start : piece.start + offset
  for (let i = first; i < segs.length && segs[i].block === block; i++) if (at < segs[i].to) return i
  return first
}
