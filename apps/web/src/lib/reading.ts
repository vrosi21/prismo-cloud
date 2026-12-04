import { createStore } from './store'

// Reading mode: a notebook on the whole screen, to read and not to change,
// in a font and size of the reader's choice (components/Reader.tsx). The
// choices are kept on this device. It reads aloud too, with the same voice choices kept (components/Listen.tsx).

export type FontId = 'atkinson' | 'lexend' | 'opendyslexic' | 'andika' | 'literata' | 'inter' | '8bit' | '16bit'
/** What to do with a formula or code when reading aloud. */
export type Say = 'read' | 'say' | 'skip'
export interface ListenPrefs {
  /** Who makes the speech: the device's own voices, or Kokoro in this browser. */
  source: 'device' | 'kokoro'
  /** A device voice (its voiceURI); null = the first one on the device in English. */
  deviceVoice: string | null
  kokoroVoice: string
  /** Where Kokoro runs: the graphics chip if there is one, or the processor. */
  kokoroOn: 'auto' | 'gpu' | 'cpu'
  /** 1 = normal speed. */
  rate: number
  inlineMath: Say
  blockMath: Say
  code: Say
  /** Not in the UI: 0 mutes, for trying it out quietly. */
  volume: number
}
export interface ReadPrefs {
  font: FontId
  /** The text size in px, before a font's own scale. */
  size: number
  spacing: 'snug' | 'normal' | 'airy'
  width: 'narrow' | 'wide'
  colors: 'paper' | 'white' | 'night'
  /** Whether reading mode asks the browser for the full screen. */
  full: boolean
  listen: ListenPrefs
}

const LISTEN: ListenPrefs = {
  source: 'device',
  deviceVoice: null,
  kokoroVoice: 'af_heart',
  kokoroOn: 'auto',
  rate: 1,
  inlineMath: 'read',
  blockMath: 'say',
  code: 'say',
  volume: 1,
}
const DEFAULTS: ReadPrefs = { font: 'atkinson', size: 20, spacing: 'normal', width: 'narrow', colors: 'paper', full: true, listen: LISTEN }
const KEY = 'prismo.reader'

function load(): ReadPrefs {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReadPrefs>
    return { ...DEFAULTS, ...saved, listen: { ...LISTEN, ...saved.listen } }
  } catch {
    return DEFAULTS
  }
}

export const readPrefs = createStore<ReadPrefs>(load())
export function setReadPrefs(change: Partial<ReadPrefs>) {
  const next = { ...readPrefs.get(), ...change }
  readPrefs.set(next)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* not remembered */
  }
}

export function setListen(change: Partial<ListenPrefs>) {
  setReadPrefs({ listen: { ...readPrefs.get().listen, ...change } })
}

/** The notebook being read, or null. */
export const reading = createStore<string | null>(null)

/**
 * Open a notebook in reading mode. Call it from the click itself: the
 * browser gives the full screen only while it still counts as the user's.
 */
export function openReader(id: string) {
  if (readPrefs.get().full && !document.fullscreenElement && document.fullscreenEnabled) void document.documentElement.requestFullscreen().catch(() => {})
  reading.set(id)
}

export function closeReader() {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
  reading.set(null)
}
