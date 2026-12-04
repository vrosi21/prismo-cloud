import { createStore } from '../store'
import type { Speaking, SpeakOpts, Voice } from './voices'

// Kokoro in this browser: a worker (./kokoro.worker.ts) makes the speech,
// this side asks for sentences, keeps the last ones made (so going back or
// making ahead costs nothing twice) and plays them. Speed is the player's
// playbackRate, pitch kept, so changing it needs no new speech.

export interface KokoroState {
  status: 'off' | 'loading' | 'ready' | 'failed'
  /** The model's download, 0..100. */
  progress: number
  /** Where it runs. */
  on: 'gpu' | 'cpu' | null
  voices: Voice[]
  /** How much faster than it speaks it made the last sentence (2 = twice as fast). */
  pace: number | null
  error: string | null
}

export const kokoro = createStore<KokoroState>({ status: 'off', progress: 0, on: null, voices: [], pace: null, error: null })
const patch = (c: Partial<KokoroState>) => kokoro.set({ ...kokoro.get(), ...c })

let worker: Worker | null = null
/** Set while a start checks for a graphics chip (a count, so a stop can call it off). */
let starting = 0
let startCount = 0
let nextId = 1
const waiting = new Map<number, (wav: Blob | null) => void>()
const made = new Map<string, Promise<Blob | null>>()
const KEEP = 80

const ACCENT: Record<string, string> = { 'en-us': 'US', 'en-gb': 'UK' }
/** Kokoro's own marks for its voices, best first: A, A-, B+, B, ... F+, F; none last. */
const grade = (g?: string) => (g ? (g.charCodeAt(0) - 65) * 3 + (g[1] === '+' ? 0 : g[1] === '-' ? 2 : 1) : 99)

async function hasGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown> } }).gpu
  if (!gpu) return false
  return gpu.requestAdapter().then((a) => a !== null, () => false)
}

/** Start Kokoro (once): the graphics chip when there is one and it is allowed, else the processor. */
export async function startKokoro(on: 'auto' | 'gpu' | 'cpu') {
  // Marked at once: a second call while the graphics check runs starts no second worker.
  if (worker || starting) return
  const mine = ++startCount
  starting = mine
  const gpu = on !== 'cpu' && (await hasGpu())
  // Stopped (or started anew) while checking.
  if (starting !== mine) return
  starting = 0
  patch({ status: 'loading', progress: 0, on: gpu ? 'gpu' : 'cpu', error: null })
  const w = new Worker(new URL('./kokoro.worker.ts', import.meta.url), { type: 'module' })
  worker = w
  w.onmessage = (e: MessageEvent) => {
    if (worker !== w) return
    const m = e.data
    if (m.type === 'progress' && kokoro.get().status === 'loading') patch({ progress: Math.round(m.progress) })
    else if (m.type === 'warming') patch({ progress: 100 })
    else if (m.type === 'ready')
      patch({
        status: 'ready',
        progress: 100,
        voices: (m.voices as { id: string; name: string; language: string; gender: string; overallGrade?: string }[])
          .filter((v) => v.language.startsWith('en'))
          .sort((a, b) => grade(a.overallGrade) - grade(b.overallGrade) || a.name.localeCompare(b.name))
          .map((v) => ({ id: v.id, label: `${v.name} · ${ACCENT[v.language] ?? v.language} · ${v.gender.toLowerCase()}${v.overallGrade ? ` · ${v.overallGrade}` : ''}`, lang: v.language, local: true })),
      })
    else if (m.type === 'failed') {
      // Nothing more will come: the sentences waiting are answered empty.
      worker?.terminate()
      worker = null
      waiting.forEach((done) => done(null))
      waiting.clear()
      made.clear()
      // The graphics chip would not take it: on "best there is", the processor.
      if (gpu && on === 'auto') return void startKokoro('cpu')
      patch({ status: 'failed', error: m.error })
    } else if (m.type === 'audio') {
      if (m.pcm && m.ms) patch({ pace: Math.round((m.pcm.length / m.rate / (m.ms / 1000)) * 10) / 10 })
      waiting.get(m.id)?.(m.pcm ? wavOf(m.pcm, m.rate) : null)
      waiting.delete(m.id)
    }
  }
  // The graphics chip takes the full model (about 330 MB); the processor a smaller one (about 90 MB).
  w.postMessage({ type: 'load', device: gpu ? 'webgpu' : 'wasm', dtype: gpu ? 'fp32' : 'q8' })
}

/** Stop Kokoro and let go of the memory it holds (to switch where it runs). */
export function stopKokoro() {
  starting = 0
  worker?.terminate()
  worker = null
  waiting.forEach((done) => done(null))
  waiting.clear()
  made.clear()
  patch({ status: 'off', progress: 0, on: null, pace: null })
}

function make(text: string, voice: string, urgent: boolean): Promise<Blob | null> {
  const key = `${voice}|${text}`
  const hit = made.get(key)
  if (hit) return hit
  const p = new Promise<Blob | null>((res) => {
    if (!worker) return res(null)
    const id = nextId++
    waiting.set(id, res)
    worker.postMessage({ type: 'speak', id, text, voice, urgent })
  })
  made.set(key, p)
  // A failed one is tried again next time.
  void p.then((b) => b === null && made.get(key) === p && made.delete(key))
  if (made.size > KEEP) made.delete(made.keys().next().value!)
  return p
}

/** Make the next sentences while this one plays. */
export function makeAhead(texts: string[], voice: string) {
  texts.forEach((t) => void make(t, voice, false))
}

/** A jump: drop what was waiting to be made ahead (they come back empty and are forgotten). */
export function forgetAhead() {
  worker?.postMessage({ type: 'clear' })
}

export function speakKokoro(text: string, o: SpeakOpts): Speaking {
  let audio: HTMLAudioElement | null = null
  let stopped = false
  let rate = o.rate
  const done = (async (): Promise<'end' | 'error'> => {
    const wav = await make(text, o.voice ?? 'af_heart', true)
    if (stopped) return 'end'
    if (!wav) return 'error'
    const url = URL.createObjectURL(wav)
    try {
      audio = new Audio(url)
      audio.preservesPitch = true
      audio.playbackRate = rate
      audio.volume = o.volume
      const a = audio
      return await new Promise<'end' | 'error'>((res) => {
        a.onended = () => res('end')
        a.onerror = () => res(stopped ? 'end' : 'error')
        a.onpause = () => stopped && res('end')
        a.play().catch(() => res(stopped ? 'end' : 'error'))
      })
    } finally {
      URL.revokeObjectURL(url)
    }
  })()
  return {
    done,
    stop: () => {
      stopped = true
      audio?.pause()
    },
    setRate: (r) => {
      rate = r
      if (audio) audio.playbackRate = r
      return true
    },
  }
}

/** 16-bit mono WAV from Kokoro's samples, for an <audio> to play. */
function wavOf(pcm: Float32Array, rate: number): Blob {
  const buf = new ArrayBuffer(44 + pcm.length * 2)
  const v = new DataView(buf)
  const str = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  v.setUint32(4, 36 + pcm.length * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  v.setUint32(16, 16, true)
  v.setUint16(20, 1, true)
  v.setUint16(22, 1, true)
  v.setUint32(24, rate, true)
  v.setUint32(28, rate * 2, true)
  v.setUint16(32, 2, true)
  v.setUint16(34, 16, true)
  str(36, 'data')
  v.setUint32(40, pcm.length * 2, true)
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true)
  return new Blob([buf], { type: 'audio/wav' })
}
