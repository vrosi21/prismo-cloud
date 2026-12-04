/// <reference lib="webworker" />
import { KokoroTTS } from 'kokoro-web'

// Kokoro, in a worker so the page stays smooth while it makes speech. The
// model comes from Hugging Face once and is kept by the browser; the text
// never leaves this device. One sentence at a time, the one being waited
// for first.

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX'

interface Job {
  id: number
  text: string
  voice: string
}

let tts: KokoroTTS | null = null
let queue: Job[] = []
let busy = false
const post = (m: unknown, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(m, transfer)

// The graphics chip's model (model.onnx, 326 MB) is too big for the browser's
// cache, which refuses entries past about 200 MB, so it would come down again
// on every visit. It is kept in this site's private files (OPFS) instead: saved
// as it downloads, put in place only when whole, and read from there after.
const BIG = /\/onnx\/model\.onnx$/
const net = self.fetch.bind(self)

async function keep(dir: FileSystemDirectoryHandle, name: string, body: ReadableStream<Uint8Array>, size: number) {
  const out = await (await dir.getFileHandle(name, { create: true })).createWritable()
  let got = 0
  try {
    await body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform: (c, ctl) => ((got += c.length), ctl.enqueue(c)) })).pipeTo(out, { preventClose: true })
    // Until close() nothing is written over: a cut download leaves no half file.
    if (size && got !== size) await out.abort()
    else await out.close()
  } catch {
    await out.abort().catch(() => {})
  }
}

self.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (!BIG.test(new URL(url).pathname) || !navigator.storage?.getDirectory) return net(input, init)
  const name = url.split('/').pop()!
  try {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('kokoro', { create: true })
    const file = await dir
      .getFileHandle(name)
      .then((h) => h.getFile())
      .catch(() => null)
    if (file?.size) return new Response(file, { headers: { 'Content-Length': String(file.size), 'Content-Type': 'application/octet-stream' } })
    const res = await net(input, init)
    if (!res.ok || !res.body) return res
    const [mine, theirs] = res.body.tee()
    void keep(dir, name, mine, Number(res.headers.get('Content-Length')) || 0)
    return new Response(theirs, { status: res.status, headers: res.headers })
  } catch {
    // No private files here (some browsers, private windows): download as before.
    return net(input, init)
  }
}

async function run() {
  if (busy || !tts) return
  busy = true
  while (queue.length) {
    const job = queue.shift()!
    try {
      const t0 = performance.now()
      const out = await tts.generate(job.text, { voice: job.voice })
      const pcm = out.audio
      post({ type: 'audio', id: job.id, pcm, rate: out.sampling_rate, ms: performance.now() - t0 }, [pcm.buffer])
    } catch (err) {
      post({ type: 'audio', id: job.id, pcm: null, error: String(err) })
    }
  }
  busy = false
}

self.onmessage = async (e: MessageEvent) => {
  const m = e.data
  if (m.type === 'load') {
    try {
      tts = await KokoroTTS.from_pretrained(MODEL, {
        dtype: m.dtype,
        device: m.device,
        progress_callback: (p) => {
          if (p.status === 'progress' && p.file?.endsWith('.onnx')) post({ type: 'progress', progress: p.progress ?? 0 })
        },
      })
      // The first sentence on a graphics chip waits for its programs to be
      // built (seconds): done here, so the reader's first one comes quickly.
      post({ type: 'warming' })
      await tts.generate('Ready.', { voice: 'af_heart' }).catch(() => null)
      post({ type: 'ready', voices: Object.entries(tts.voices).map(([id, v]) => ({ id, ...v })) })
      void run()
    } catch (err) {
      post({ type: 'failed', error: String(err) })
    }
  } else if (m.type === 'speak') {
    const job = { id: m.id, text: m.text, voice: m.voice }
    if (m.urgent) queue.unshift(job)
    else queue.push(job)
    void run()
  } else if (m.type === 'clear') {
    // A jump: what was made ahead is not needed any more.
    for (const job of queue) post({ type: 'audio', id: job.id, pcm: null })
    queue = []
  }
}
