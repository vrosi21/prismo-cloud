import { createStore, useStore } from './store'

export const THEMES = [
  { id: 'timeroom', name: 'Time Room', hint: 'inside the cube' },
  { id: 'multiverse', name: 'Multiverse', hint: 'the void outside' },
  { id: 'bmo', name: 'BMO', hint: 'mint screen' },
] as const

export type ThemeId = (typeof THEMES)[number]['id']

// How things are drawn, apart from where you are (the theme): big pixels,
// finer pixels, or no pixels at all. theme.css, "Looks".
export const LOOKS = [
  { id: '8bit', name: '8-bit', hint: 'big pixels, as it was' },
  { id: '16bit', name: '16-bit', hint: 'finer pixels, easier to read' },
  { id: 'smooth', name: 'smooth', hint: 'no pixels: plain type, round corners' },
] as const

export type LookId = (typeof LOOKS)[number]['id']

// Smooth is switched off for now (user, 2026-12-01): its CSS stays in
// theme.css, it is just not offered, and a saved "smooth" reads as 8-bit.
const OFF: LookId[] = ['smooth']
export const LOOKS_ON = LOOKS.filter((l) => !OFF.includes(l.id))

// localStorage can throw (private windows, blocked storage); the app must
// still work, just without remembering.
function read(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* not remembered, nothing else to do */
  }
}

const saved = read('prismo.theme')
const themeStore = createStore<ThemeId>(THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : 'timeroom')
const scanlineStore = createStore<boolean>(read('prismo.scanlines') === 'on')
const savedLook = read('prismo.look')
const lookStore = createStore<LookId>(LOOKS_ON.some((l) => l.id === savedLook) ? (savedLook as LookId) : '8bit')
if (savedLook && !LOOKS_ON.some((l) => l.id === savedLook)) document.documentElement.dataset.look = '8bit'

// The phone's status bar and the installed app's title bar take this
// colour: the wall of the theme in use.
export function syncThemeColor() {
  const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  const meta = document.querySelector('meta[name="theme-color"]')
  if (bg && meta) meta.setAttribute('content', bg)
}
syncThemeColor()

// Android paints the bar behind its own buttons (back, home) in the
// installed app's manifest colour, and it cannot be textured: each theme has
// a manifest in its bottom bar's colour (public/manifest-*.webmanifest), so
// the buttons sit on what looks like the app's own bar. Android picks a
// changed manifest up the next times the app opens (up to a day).
const manifestFor = (id: ThemeId) => (id === 'timeroom' ? '/manifest.webmanifest' : `/manifest-${id}.webmanifest`)

export function setTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id
  write('prismo.theme', id)
  themeStore.set(id)
  syncThemeColor()
  document.querySelector('link[rel="manifest"]')?.setAttribute('href', manifestFor(id))
}

export function setScanlines(on: boolean) {
  document.documentElement.dataset.scanlines = on ? 'on' : 'off'
  write('prismo.scanlines', on ? 'on' : 'off')
  scanlineStore.set(on)
}

export function setLook(id: LookId) {
  document.documentElement.dataset.look = id
  write('prismo.look', id)
  lookStore.set(id)
}

export const useTheme = () => useStore(themeStore)
export const useLook = () => useStore(lookStore)
export const useScanlines = () => useStore(scanlineStore)
export const currentTheme = () => themeStore.get()
