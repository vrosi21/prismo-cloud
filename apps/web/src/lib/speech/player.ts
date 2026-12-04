import { readPrefs } from '../reading'
import { createStore } from '../store'
import { forgetAhead, makeAhead, speakKokoro } from './kokoro'
import { rangeOf, segmentAt, segmentsOf, type Segment } from './segments'
import { speakDevice, type Speaking } from './voices'

// Reading aloud: the page's sentences one after another, the one being
// said marked (and its word, when the voice tells), the page following it.
// A tap on the page starts from there; back and next go a block at a time.
// Pausing stops the sentence; playing again starts it over, which every
// voice can do (pausing in the middle is unreliable on phones).

export interface PlayerState {
  open: boolean
  playing: boolean
  /** The sentence being said, or next. */
  index: number
  total: number
  /** A line about what is going on ("this voice could not speak"), or null. */
  note: string | null
}

export const player = createStore<PlayerState>({ open: false, playing: false, index: 0, total: 0, note: null })
const patch = (c: Partial<PlayerState>) => player.set({ ...player.get(), ...c })

let root: HTMLElement | null = null
let segs: Segment[] = []
let built: Promise<void> = Promise.resolve()
let run = 0
let now: Speaking | null = null
let lock: { release(): Promise<void> } | null = null

const marks = typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined' ? CSS.highlights : null
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

function clearMarks() {
  root?.querySelectorAll('.rd-reading').forEach((el) => el.classList.remove('rd-reading'))
  marks?.delete('rd-now')
  marks?.delete('rd-word')
}

function mark(seg: Segment) {
  if (!seg.block.classList.contains('rd-reading')) {
    clearMarks()
    seg.block.classList.add('rd-reading')
  }
  const r = seg.pieces.length ? rangeOf(seg) : null
  if (marks) {
    if (r) marks.set('rd-now', new Highlight(r))
    else marks.delete('rd-now')
    marks.delete('rd-word')
  }
  // Follow along, but only when it went out of sight.
  const box = seg.block.getBoundingClientRect()
  const view = (root?.closest('.reader-body') ?? document.documentElement).getBoundingClientRect()
  if (box.top < view.top + 60 || box.bottom > view.bottom - 90) seg.block.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

function markWord(seg: Segment, at: number, length: number) {
  if (!marks || !seg.pieces.length || !length) return
  // The word's place in what was said, back to its place on the page.
  const start = seg.from + at
  const r = rangeOf(seg, start, start + length)
  if (r) marks.set('rd-word', new Highlight(r))
}

async function wake(on: boolean) {
  try {
    if (on && !lock) lock = (await (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock?.request('screen')) ?? null
    else if (!on && lock) {
      await lock.release()
      lock = null
    }
  } catch {
    /* the screen may sleep */
  }
}

/** Open the player on a page (its root element). */
export function openPlayer(el: HTMLElement) {
  root = el
  patch({ open: true, note: null })
  rebuild()
}

/** The page or the settings changed: work out the sentences again (stops speaking). */
export function rebuild() {
  if (!root) return
  stop()
  const el = root
  built = segmentsOf(el, readPrefs.get().listen).then((s) => {
    if (root !== el) return
    segs = s
    patch({ total: s.length, index: Math.min(player.get().index, Math.max(0, s.length - 1)) })
  })
}

export function closePlayer() {
  stop()
  clearMarks()
  root = null
  segs = []
  patch({ open: false, playing: false, index: 0, total: 0, note: null })
}

function stop() {
  run++
  now?.stop()
  now = null
  forgetAhead()
  if (player.get().playing) patch({ playing: false })
  void wake(false)
}

export function pause() {
  stop()
}

/** Play from a sentence (default: where it is). */
export function play(from?: number) {
  stop()
  const id = run
  patch({ playing: true, note: null, ...(from !== undefined ? { index: from } : {}) })
  void wake(true)
  void loop(id)
}

async function loop(id: number) {
  await built
  // Past the end: start over.
  if (player.get().index >= segs.length) patch({ index: 0 })
  while (id === run && player.get().index < segs.length) {
    const i = player.get().index
    const seg = segs[i]
    const p = readPrefs.get().listen
    mark(seg)
    const say = p.source === 'kokoro' ? speakKokoro : speakDevice
    if (p.source === 'kokoro')
      makeAhead(
        segs.slice(i + 1, i + 4).map((s) => s.text),
        p.kokoroVoice,
      )
    const voice = p.source === 'kokoro' ? p.kokoroVoice : p.deviceVoice
    now = say(seg.text, { voice, rate: p.rate, volume: p.volume, onWord: (at, len) => id === run && markWord(seg, at, len) })
    const how = await now.done
    if (id !== run) return
    if (how === 'error') {
      patch({ playing: false, note: p.source === 'kokoro' ? 'Kokoro could not say this; is it loaded?' : 'this voice could not speak; pick another one' })
      void wake(false)
      return
    }
    if (seg.pause) {
      await sleep(seg.pause / p.rate)
      if (id !== run) return
    }
    patch({ index: i + 1 })
  }
  if (id === run) {
    patch({ playing: false, index: 0 })
    clearMarks()
    void wake(false)
  }
}

/** Back or forward one block (a paragraph, a list item, a formula). */
export async function step(by: 1 | -1) {
  await built
  const i = Math.min(player.get().index, segs.length - 1)
  if (i < 0) return
  const block = segs[i].block
  let to = i
  if (by === 1) {
    while (to < segs.length && segs[to].block === block) to++
    if (to >= segs.length) return
  } else {
    const first = segs.findIndex((s) => s.block === block)
    to = i > first ? first : Math.max(0, segs.findIndex((s) => s.block === segs[Math.max(0, first - 1)].block))
  }
  if (player.get().playing) play(to)
  else {
    patch({ index: to })
    mark(segs[to])
  }
}

/** A tap on the page: read from that sentence. False when it was not on the text. */
export function tapAt(target: Element, x: number, y: number): boolean {
  const i = segmentAt(segs, target, x, y)
  if (i < 0) return false
  play(i)
  return true
}

/** The speed changed: now if the voice can, else from the start of this sentence. */
export function rateChanged(rate: number) {
  if (!player.get().playing || !now) return
  if (!now.setRate(rate)) play()
}
