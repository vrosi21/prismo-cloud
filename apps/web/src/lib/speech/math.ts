import baseUrl from 'speech-rule-engine/lib/mathmaps/base.json?url'
import enUrl from 'speech-rule-engine/lib/mathmaps/en.json?url'

// Formulas as words ("x squared", "V of s equals..."), by the Speech Rule
// Engine that screen readers use, from the MathML KaTeX puts beside every
// formula. Its rules (about 0.5 MB) load from this site, only the first
// time a notebook with maths is read aloud.

type Sre = typeof import('speech-rule-engine')
let ready: Promise<Sre | null> | null = null

function load(): Promise<Sre | null> {
  ready ??= (async () => {
    const files: Record<string, string> = { base: baseUrl, en: enUrl }
    // Read before the engine starts: where its rules come from, and how it speaks.
    ;(globalThis as { SREfeature?: object }).SREfeature = {
      locale: 'en',
      domain: 'clearspeak',
      modality: 'speech',
      custom: (locale: string) => (files[locale] ? fetch(files[locale]).then((r) => r.text()) : Promise.reject(new Error(`no rules for ${locale}`))),
    }
    const mod = (await import('speech-rule-engine')) as Sre & { default?: Sre }
    const sre = (mod.default ?? mod) as Sre
    await sre.engineReady()
    return sre
  })().catch(() => null)
  return ready
}

/** A formula's MathML as words, or null when it cannot be said. */
export async function mathWords(mathml: string): Promise<string | null> {
  const sre = await load()
  if (!sre) return null
  try {
    return sre.toSpeech(mathml).trim() || null
  } catch {
    return null
  }
}
