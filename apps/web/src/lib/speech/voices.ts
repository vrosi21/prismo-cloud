// The two makers of speech behind one shape: say a sentence, tell when it
// is over, stop on demand. The device's own voices (Web Speech) and Kokoro,
// running in this browser (./kokoro.ts).

export interface Voice {
  id: string
  label: string
  lang: string
  /** Made on the device; an online voice sends the text to its maker (Google, Microsoft). */
  local: boolean
}

export interface SpeakOpts {
  voice: string | null
  rate: number
  volume: number
  /** A word starts (where the voice says so): its place in the text. */
  onWord?: (at: number, length: number) => void
}

export interface Speaking {
  /** Over: 'end' when said, 'error' when the voice failed. Stopping ends it too. */
  done: Promise<'end' | 'error'>
  stop(): void
  /** Change the speed while it plays; false when it has to start the sentence again. */
  setRate(rate: number): boolean
}

const synth = () => (typeof speechSynthesis === 'undefined' ? null : speechSynthesis)

export function deviceVoices(): Promise<Voice[]> {
  const s = synth()
  if (!s) return Promise.resolve([])
  const read = () =>
    s
      .getVoices()
      .map((v) => ({ id: v.voiceURI, label: v.name, lang: v.lang, local: v.localService }))
      .sort((a, b) => Number(b.lang.startsWith('en')) - Number(a.lang.startsWith('en')) || Number(b.local) - Number(a.local) || a.label.localeCompare(b.label))
  const now = read()
  if (now.length) return Promise.resolve(now)
  // Chrome fills the list a moment later.
  return new Promise((res) => {
    const t = setTimeout(() => res(read()), 1500)
    s.addEventListener(
      'voiceschanged',
      () => {
        clearTimeout(t)
        res(read())
      },
      { once: true },
    )
  })
}

/** The voice to use: the one picked, else the first English one on the device. */
export function deviceVoiceFor(id: string | null): SpeechSynthesisVoice | null {
  const all = synth()?.getVoices() ?? []
  return all.find((v) => v.voiceURI === id) ?? all.find((v) => v.lang.startsWith('en') && v.localService) ?? all.find((v) => v.default) ?? null
}

export function speakDevice(text: string, o: SpeakOpts): Speaking {
  const s = synth()
  if (!s) return { done: Promise.resolve('error'), stop: () => {}, setRate: () => false }
  const u = new SpeechSynthesisUtterance(text)
  const v = deviceVoiceFor(o.voice)
  if (v) {
    u.voice = v
    u.lang = v.lang
  }
  u.rate = o.rate
  u.volume = o.volume
  u.onboundary = (e) => {
    if (e.name !== 'word') return
    const len = e.charLength || (/^\S+/.exec(text.slice(e.charIndex))?.[0].length ?? 0)
    o.onWord?.(e.charIndex, len)
  }
  let stopped = false
  const done = new Promise<'end' | 'error'>((res) => {
    u.onend = () => res('end')
    // Stopping a voice also comes as an error ("interrupted", "canceled").
    u.onerror = () => res(stopped ? 'end' : 'error')
  })
  s.speak(u)
  return {
    done,
    stop: () => {
      stopped = true
      s.cancel()
    },
    setRate: () => false,
  }
}
