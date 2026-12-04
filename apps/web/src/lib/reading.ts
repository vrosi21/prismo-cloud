import { createStore } from './store'

// Reading mode: a notebook on the whole screen, to read and not to change,
// in a font and size of the reader's choice (components/Reader.tsx). The
// choices are kept on this device. Later it reads aloud too (text to speech).

export type FontId = 'atkinson' | 'lexend' | 'opendyslexic' | 'andika' | 'literata' | 'inter' | '8bit' | '16bit'
export interface ReadPrefs {
  font: FontId
  /** The text size in px, before a font's own scale. */
  size: number
  spacing: 'snug' | 'normal' | 'airy'
  width: 'narrow' | 'wide'
  colors: 'paper' | 'white' | 'night'
  /** Whether reading mode asks the browser for the full screen. */
  full: boolean
}

const DEFAULTS: ReadPrefs = { font: 'atkinson', size: 20, spacing: 'normal', width: 'narrow', colors: 'paper', full: true }
const KEY = 'prismo.reader'

function load(): ReadPrefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ReadPrefs>) }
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
