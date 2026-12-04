import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from 'react'
import '@fontsource/atkinson-hyperlegible-next/400.css'
import '@fontsource/atkinson-hyperlegible-next/400-italic.css'
import '@fontsource/atkinson-hyperlegible-next/700.css'
import '@fontsource/lexend/400.css'
import '@fontsource/lexend/700.css'
import '@fontsource/opendyslexic/400.css'
import '@fontsource/opendyslexic/400-italic.css'
import '@fontsource/opendyslexic/700.css'
import '@fontsource/andika/400.css'
import '@fontsource/andika/400-italic.css'
import '@fontsource/andika/700.css'
import '@fontsource/literata/400.css'
import '@fontsource/literata/400-italic.css'
import '@fontsource/literata/700.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/400-italic.css'
import '@fontsource/inter/700.css'
import { titleOf, useItem } from '../lib/items'
import { readPrefs, setReadPrefs, type FontId, type ReadPrefs } from '../lib/reading'
import { useStore } from '../lib/store'
import { stopKokoro } from '../lib/speech/kokoro'
import { closePlayer, openPlayer, pause, play, player, rebuild, tapAt } from '../lib/speech/player'
import { useChapterColors } from '../lib/types'
import { ListenBar } from './Listen'
import NotebookEditor from './NotebookEditor'

// Reading mode: a notebook on the whole screen, only to read. Plain text in
// a font chosen for reading (some made for dyslexia), not the app's pixels,
// unless the reader picks those. Size, spacing, line length and colours are
// the reader's too. The fonts load with this file, so only when reading.
//
// "listen" reads it aloud (components/Listen.tsx, lib/speech): a tap on a
// paragraph reads from there, space plays and pauses.

interface Font {
  id: FontId
  label: string
  note: string
  body: string
  /** The headings' font, when not the body's (the pixel looks). */
  head?: string
  /** Pixel fonts run small or large: scaled so 20 reads like 20. */
  scale?: number
  headScale?: number
}

export const FONTS: Font[] = [
  { id: 'atkinson', label: 'Atkinson Hyperlegible', note: 'every letter told apart; made for low vision', body: '"Atkinson Hyperlegible Next", system-ui, sans-serif' },
  { id: 'lexend', label: 'Lexend', note: 'wide and even; made to read faster', body: '"Lexend", system-ui, sans-serif' },
  { id: 'opendyslexic', label: 'OpenDyslexic', note: 'for dyslexia: heavy bottoms keep letters from turning', body: '"OpenDyslexic", system-ui, sans-serif', scale: 0.9 },
  { id: 'andika', label: 'Andika', note: 'for dyslexia and new readers: b d p q look different', body: '"Andika", system-ui, sans-serif' },
  { id: 'literata', label: 'Literata', note: 'a book serif, for long reads', body: '"Literata", Georgia, serif' },
  { id: 'inter', label: 'Inter', note: 'a plain, neutral sans', body: '"Inter", system-ui, sans-serif' },
  { id: '8bit', label: '8-bit', note: "the app's own pixels", body: '"VT323", ui-monospace, monospace', head: '"Press Start 2P", ui-monospace, monospace', scale: 1.25, headScale: 0.55 },
  { id: '16bit', label: '16-bit', note: "the app's softer pixels", body: '"Pixelify Sans", ui-monospace, monospace', head: '"Silkscreen", ui-monospace, monospace', headScale: 0.85 },
]

const SPACING = {
  snug: { lh: 1.4, ls: '0', ws: '0' },
  normal: { lh: 1.65, ls: '0', ws: '0' },
  // More room between letters, words and lines helps many dyslexic readers.
  airy: { lh: 2, ls: '0.05em', ws: '0.16em' },
}
const WIDTH = { narrow: '36em', wide: '52em' }
const SIZES = { min: 14, max: 40 }

export default function Reader({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: item, isPending, isError } = useItem(id)
  const p = useStore(readPrefs)
  const chapterColors = useChapterColors()
  const [tools, setTools] = useState(false)
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement))
  const body = useRef<HTMLDivElement>(null)
  const article = useRef<HTMLElement>(null)
  const listening = useStore(player).open

  useEffect(() => body.current?.focus(), [])
  // Leaving reading mode stops the voice and lets Kokoro's memory go.
  useEffect(
    () => () => {
      closePlayer()
      stopKokoro()
    },
    [],
  )
  // The text came in or changed: the sentences are worked out again, once it is on the page.
  useEffect(() => {
    if (!player.get().open) return
    let b = 0
    const a = requestAnimationFrame(() => (b = requestAnimationFrame(rebuild)))
    return () => {
      cancelAnimationFrame(a)
      cancelAnimationFrame(b)
    }
  }, [item?.body])
  // Escape from anywhere: the settings first, then reading mode. And while
  // reading, no key reaches the app behind it, even when focus fell out.
  const toolsOpen = useRef(tools)
  toolsOpen.current = tools
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (!toolsOpen.current) return onClose()
        setTools(false)
        body.current?.focus()
      } else if (!(e.target instanceof Element && e.target.closest('.reader'))) e.stopPropagation()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])
  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])

  const font = FONTS.find((f) => f.id === p.font) ?? FONTS[0]
  const sp = SPACING[p.spacing]
  const size = (by: number) => setReadPrefs({ size: Math.max(SIZES.min, Math.min(SIZES.max, p.size + by)) })
  const style = {
    '--rd-font': font.body,
    '--rd-head': font.head ?? font.body,
    '--rd-hs': font.headScale ?? 1,
    '--rd-size': `${Math.round(p.size * (font.scale ?? 1))}px`,
    '--rd-lh': sp.lh,
    '--rd-ls': sp.ls,
    '--rd-ws': sp.ws,
    '--rd-width': WIDTH[p.width],
  } as CSSProperties

  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    else void document.documentElement.requestFullscreen().catch(() => {})
    setReadPrefs({ full: !document.fullscreenElement })
  }

  const listen = () => {
    if (listening) closePlayer()
    else if (article.current) openPlayer(article.current)
  }
  // A tap on the text while listening: read from there (links and buttons work as ever).
  const onTap = (e: ReactMouseEvent) => {
    if (tools) return setTools(false)
    const t = e.target as Element
    if (listening && !t.closest('a, button, input, select, label, textarea') && !window.getSelection()?.toString()) tapAt(t, e.clientX, e.clientY)
  }

  const onKey = (e: ReactKeyboardEvent) => {
    // The walls, undo and the command palette stay out of it while reading.
    e.stopPropagation()
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest('input, select, textarea')) return
    if (e.key === '+' || e.key === '=') size(2)
    else if (e.key === '-') size(-2)
    else if (e.key === ' ' && listening && !(e.target as HTMLElement).closest('button, a')) {
      e.preventDefault()
      if (player.get().playing) pause()
      else play()
    }
  }

  const title = item ? titleOf(item) || 'untitled notebook' : ''
  const text = item?.body?.trim() ?? ''
  return (
    <div className="reader" role="dialog" aria-modal="true" aria-label={`reading ${title}`} data-colors={p.colors} style={style} onKeyDown={onKey}>
      <header className="reader-bar">
        <button type="button" className="rd-btn" onClick={onClose} title="close (esc)">
          close
        </button>
        <span className="reader-name">{title}</span>
        {text && (
          <button type="button" className="rd-btn" aria-pressed={listening} onClick={listen} title="read it aloud">
            listen
          </button>
        )}
        <button type="button" className="rd-btn" aria-expanded={tools} onClick={() => setTools(!tools)} title="font, size, spacing, colours">
          Aa
        </button>
        {document.fullscreenEnabled && (
          <button type="button" className="rd-btn" aria-pressed={full} onClick={toggleFull} title={full ? 'leave the full screen' : 'full screen'}>
            {full ? 'window' : 'full'}
          </button>
        )}
      </header>
      {tools && <Tools p={p} size={size} />}
      <div className="reader-body" ref={body} tabIndex={-1} onClick={onTap}>
        <article className="reader-col" ref={article}>
          {isPending ? (
            <p className="reader-empty">loading...</p>
          ) : isError || !item ? (
            <p className="reader-empty">this notebook could not be loaded.</p>
          ) : (
            <>
              <h1 className="reader-title">{title}</h1>
              {text ? <NotebookEditor value={item.body ?? ''} editable={false} chapterColors={chapterColors} /> : <p className="reader-empty">nothing written here yet.</p>}
            </>
          )}
        </article>
      </div>
      {listening && <ListenBar onClose={closePlayer} />}
    </div>
  )
}

/** A row of buttons for one setting. Outside Tools, so a press does not rebuild it (and lose focus). */
function Choice<K extends 'spacing' | 'width' | 'colors'>({ p, k, options }: { p: ReadPrefs; k: K; options: { id: ReadPrefs[K]; label: string }[] }) {
  return (
    <div className="rd-choices" role="group" aria-label={k}>
      {options.map((o) => (
        <button key={String(o.id)} type="button" className="rd-btn" aria-pressed={p[k] === o.id} data-swatch={k === 'colors' ? String(o.id) : undefined} onClick={() => setReadPrefs({ [k]: o.id })}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Tools({ p, size }: { p: ReadPrefs; size: (by: number) => void }) {
  return (
    <div className="reader-tools" role="group" aria-label="reading settings">
      <span className="rd-label">font</span>
      <div className="rd-fonts">
        {FONTS.map((f) => (
          <button key={f.id} type="button" className="rd-font" aria-pressed={p.font === f.id} onClick={() => setReadPrefs({ font: f.id })} style={{ fontFamily: f.body }}>
            <span className="rd-font-name">{f.label}</span>
            <span className="rd-font-note">{f.note}</span>
          </button>
        ))}
      </div>
      <span className="rd-label">size</span>
      <div className="rd-choices">
        <button type="button" className="rd-btn" onClick={() => size(-2)} disabled={p.size <= SIZES.min} aria-label="smaller (-)">
          A-
        </button>
        <span className="rd-size">{p.size}</span>
        <button type="button" className="rd-btn" onClick={() => size(2)} disabled={p.size >= SIZES.max} aria-label="bigger (+)">
          A+
        </button>
      </div>
      <span className="rd-label">spacing</span>
      <Choice
        p={p}
        k="spacing"
        options={[
          { id: 'snug', label: 'snug' },
          { id: 'normal', label: 'normal' },
          { id: 'airy', label: 'airy' },
        ]}
      />
      <span className="rd-label">line length</span>
      <Choice
        p={p}
        k="width"
        options={[
          { id: 'narrow', label: 'short' },
          { id: 'wide', label: 'long' },
        ]}
      />
      <span className="rd-label">colours</span>
      <Choice
        p={p}
        k="colors"
        options={[
          { id: 'paper', label: 'paper' },
          { id: 'white', label: 'white' },
          { id: 'night', label: 'night' },
        ]}
      />
    </div>
  )
}
