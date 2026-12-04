import { useEffect, useRef, useState } from 'react'
import { readPrefs, setListen, type ListenPrefs, type Say } from '../lib/reading'
import { kokoro, speakKokoro, startKokoro, stopKokoro } from '../lib/speech/kokoro'
import { pause, play, player, rateChanged, rebuild, step } from '../lib/speech/player'
import { deviceVoiceFor, deviceVoices, speakDevice, type Speaking, type Voice } from '../lib/speech/voices'
import { useStore } from '../lib/store'

// The read-aloud bar under a page in reading mode: back, play or pause,
// next, the speed, and the voice. "voice" opens the rest: who makes the
// speech (this device or Kokoro), which voice, and what to do with maths
// and code. A tap on the page reads from there (components/Reader.tsx).

const SAMPLE = 'This is how I sound. Tap a paragraph and I read from there.'

export function ListenBar({ onClose }: { onClose: () => void }) {
  const st = useStore(player)
  const p = useStore(readPrefs).listen
  const k = useStore(kokoro)
  const [more, setMore] = useState(false)
  const [devices, setDevices] = useState<Voice[]>([])
  const sample = useRef<Speaking | null>(null)

  useEffect(() => {
    void deviceVoices().then(setDevices)
  }, [])
  useEffect(() => {
    if (p.source === 'kokoro') void startKokoro(p.kokoroOn)
  }, [p.source, p.kokoroOn])
  // New rules for maths or code: the sentences are worked out again.
  const modes = `${p.inlineMath}|${p.blockMath}|${p.code}`
  const firstModes = useRef(modes)
  useEffect(() => {
    if (modes !== firstModes.current) rebuild()
  }, [modes])
  useEffect(() => () => sample.current?.stop(), [])

  const rate = (by: number) => {
    const r = Math.round(Math.max(0.5, Math.min(2.5, p.rate + by)) * 10) / 10
    setListen({ rate: r })
    rateChanged(r)
  }
  // A new voice or maker: carry on from this sentence in it.
  const change = (c: Partial<ListenPrefs>) => {
    setListen(c)
    if (player.get().playing) play()
  }
  const hear = () => {
    pause()
    sample.current?.stop()
    const say = p.source === 'kokoro' ? speakKokoro : speakDevice
    sample.current = say(SAMPLE, { voice: p.source === 'kokoro' ? p.kokoroVoice : p.deviceVoice, rate: p.rate, volume: p.volume })
  }

  const where = st.total ? `${Math.min(st.index + 1, st.total)} of ${st.total}` : ''
  const note =
    st.note ??
    (p.source === 'kokoro' && k.status === 'loading'
      ? k.progress >= 100
        ? 'getting Kokoro ready: warming up'
        : `getting Kokoro ready: ${k.progress}% (the first time it downloads the voice)`
      : st.playing
        ? `sentence ${where}`
        : 'tap a paragraph to read from there')

  return (
    <div className="listen-bar" role="group" aria-label="read aloud">
      <div className="listen-main">
        <button type="button" className="rd-btn" onClick={() => void step(-1)} aria-label="back one paragraph" title="back one paragraph">
          back
        </button>
        <button type="button" className="rd-btn listen-play" onClick={() => (st.playing ? pause() : play())} title="play or pause (space)">
          {st.playing ? 'pause' : 'play'}
        </button>
        <button type="button" className="rd-btn" onClick={() => void step(1)} aria-label="next paragraph" title="next paragraph">
          next
        </button>
        <span className="listen-rate" role="group" aria-label="speed">
          <button type="button" className="rd-btn" onClick={() => rate(-0.1)} disabled={p.rate <= 0.5} aria-label="slower">
            -
          </button>
          <span className="rd-size" title="speed">
            {p.rate.toFixed(1)}x
          </span>
          <button type="button" className="rd-btn" onClick={() => rate(0.1)} disabled={p.rate >= 2.5} aria-label="faster">
            +
          </button>
        </span>
        <button type="button" className="rd-btn" aria-expanded={more} onClick={() => setMore(!more)} title="voice, maths and code">
          voice
        </button>
        <button type="button" className="rd-btn" onClick={onClose} aria-label="stop reading aloud" title="stop reading aloud">
          x
        </button>
      </div>
      <p className="listen-note" aria-live="polite">
        {note}
      </p>
      {more && (
        <div className="listen-more">
          <span className="rd-label">made by</span>
          <div className="rd-choices">
            <button type="button" className="rd-btn" aria-pressed={p.source === 'device'} onClick={() => change({ source: 'device' })}>
              this device
            </button>
            <button type="button" className="rd-btn" aria-pressed={p.source === 'kokoro'} onClick={() => change({ source: 'kokoro' })} title="a nicer voice, made in this browser">
              Kokoro
            </button>
          </div>
          {p.source === 'kokoro' && (
            <>
              <span className="rd-label">runs on</span>
              <div className="rd-choices">
                {(
                  [
                    ['auto', 'best there is'],
                    ['gpu', 'graphics chip'],
                    ['cpu', 'processor'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className="rd-btn"
                    aria-pressed={p.kokoroOn === id}
                    onClick={() => {
                      if (id === p.kokoroOn) return
                      pause()
                      stopKokoro()
                      setListen({ kokoroOn: id })
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span />
              <p className="listen-note !p-0">
                {k.status === 'ready'
                  ? `on the ${k.on === 'gpu' ? 'graphics chip' : 'processor'}${k.pace ? `: makes speech ${k.pace}x as fast as it is said${k.pace < 1.1 ? ' (too slow to keep up: it will pause between sentences)' : ''}` : ''}`
                  : k.status === 'failed'
                    ? `did not start: ${k.error ?? 'unknown'}`
                    : k.status === 'loading'
                      ? k.progress >= 100
                        ? 'warming up'
                        : `downloading the voice, ${k.progress}% (once: about ${k.on === 'gpu' ? '330' : '90'} MB, kept by the browser)`
                      : ''}
              </p>
            </>
          )}
          <span className="rd-label">voice</span>
          <div className="rd-choices">
            <VoicePick
              voices={p.source === 'kokoro' ? k.voices : devices}
              value={p.source === 'kokoro' ? p.kokoroVoice : (deviceVoiceFor(p.deviceVoice)?.voiceURI ?? '')}
              onPick={(id) => change(p.source === 'kokoro' ? { kokoroVoice: id } : { deviceVoice: id })}
              empty={p.source === 'kokoro' ? (k.status === 'ready' ? 'no voices' : 'once Kokoro is ready') : 'this browser has no voices'}
            />
            <button type="button" className="rd-btn" onClick={hear} disabled={p.source === 'kokoro' && k.status !== 'ready'}>
              hear it
            </button>
          </div>
          <SayPick label="short maths" k="inlineMath" p={p} options={['read', 'say', 'skip']} say="formula" />
          <SayPick label="formula blocks" k="blockMath" p={p} options={['say', 'read', 'skip']} say="formula" />
          <SayPick label="code blocks" k="code" p={p} options={['say', 'read', 'skip']} say="code block" />
        </div>
      )}
    </div>
  )
}

function VoicePick({ voices, value, onPick, empty }: { voices: Voice[]; value: string; onPick: (id: string) => void; empty: string }) {
  if (!voices.length) return <span className="listen-note !p-0">{empty}</span>
  const local = voices.filter((v) => v.local)
  const online = voices.filter((v) => !v.local)
  const option = (v: Voice) => (
    <option key={v.id} value={v.id}>
      {v.label}
      {v.lang && !/[(·]/.test(v.label) && !v.label.includes(v.lang) ? ` (${v.lang})` : ''}
    </option>
  )
  return (
    <select className="rd-select" value={value} onChange={(e) => onPick(e.target.value)} aria-label="voice">
      {online.length ? (
        <>
          <optgroup label="on this device">{local.map(option)}</optgroup>
          <optgroup label="online: the text goes to its maker">{online.map(option)}</optgroup>
        </>
      ) : (
        local.map(option)
      )}
    </select>
  )
}

function SayPick({ label, k, p, options, say }: { label: string; k: 'inlineMath' | 'blockMath' | 'code'; p: ListenPrefs; options: Say[]; say: string }) {
  const names: Record<Say, string> = { read: 'read it', say: `say "${say}"`, skip: 'skip' }
  return (
    <>
      <span className="rd-label">{label}</span>
      <div className="rd-choices" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o} type="button" className="rd-btn" aria-pressed={p[k] === o} onClick={() => setListen({ [k]: o })}>
            {names[o]}
          </button>
        ))}
      </div>
    </>
  )
}
