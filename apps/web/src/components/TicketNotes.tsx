import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, ApiError, type Item } from '../api'
import type { Occurrence } from '../lib/days'
import { openOnLookout, useItem, useItems } from '../lib/items'
import { errorText } from '../lib/log'
import { miniMarkdown } from '../lib/minimd'
import { chapterFor, entryFor, notebookFor, readEntry, writeEntry } from '../lib/notes'
import { useChapterColors, useLookOf } from '../lib/types'
import { Boundary } from './Boundary'
import { Cube } from './sprites'

const NotebookEditor = lazy(() => import('./NotebookEditor'))

// Notes for one appearance of a ticket (lib/notes.ts says where they go).
// Closed it shows what was written; "write" opens a small editor for just
// this entry. What is typed is put into the notebook under its chapter a
// moment later; a notebook that does not exist yet is made then, not before.

type State = 'idle' | 'saving' | 'saved' | 'error'

export function TicketNotes({ item, appearance }: { item: Item; appearance: Occurrence | null }) {
  const qc = useQueryClient()
  const lookOf = useLookOf()
  const chapterColors = useChapterColors()
  const { data: notebooks = [] } = useItems({ kind: 'notebook' })
  const [made, setMade] = useState<string | null>(null)
  const nbId = made ?? notebookFor(item, notebooks)
  const { data: nb } = useItem(nbId)
  const chapter = chapterFor(lookOf(item).type)
  const entry = entryFor(item, appearance)
  const written = nb ? readEntry(nb.body ?? '', chapter, entry) : ''
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(written)
  const [state, setState] = useState<State>('idle')
  const latest = useRef(text)
  const timer = useRef<number | undefined>(undefined)
  // Read at save time, so a save after closing still goes to the right notebook.
  const target = useRef(nbId)
  target.current = nbId
  const pending = useRef(false)

  // What was written shows when it arrives (unless being typed into).
  useEffect(() => {
    if (!open) {
      setText(written)
      latest.current = written
    }
  }, [written, open])

  const save = async () => {
    window.clearTimeout(timer.current)
    pending.current = false
    const words = latest.current
    const nbId = target.current
    setState('saving')
    try {
      if (!nbId) {
        if (!words.trim()) return setState('idle')
        // The first words: the notebook is made now, linked from the ticket.
        const fresh = await api.createItem(
          {
            kind: 'notebook',
            title: item.title || `untitled ${item.kind}`,
            body: writeEntry('', chapter, entry, words),
            collection_id: item.collection_id,
            tags: (item.tags ?? []).filter((t) => !t.includes(':') || t.startsWith('course:')),
          },
          item.id,
        )
        target.current = fresh.id
        setMade(fresh.id)
      } else {
        // Our entry only, into the notebook as it is now: a change made
        // elsewhere meanwhile is read again and kept.
        for (let tries = 0; ; tries++) {
          const now = await api.item(nbId)
          try {
            await api.updateItem(nbId, { body: writeEntry(now.body ?? '', chapter, entry, words), version: now.version })
            break
          } catch (e) {
            if (!(e instanceof ApiError && e.status === 409) || tries >= 2) throw e
          }
        }
      }
      setState('saved')
      void qc.invalidateQueries({ queryKey: ['items'] })
    } catch (e) {
      setState('error')
      console.warn(errorText(e))
    }
  }
  const change = (md: string) => {
    setText(md)
    latest.current = md
    setState('idle')
    window.clearTimeout(timer.current)
    pending.current = true
    timer.current = window.setTimeout(() => void save(), 900)
  }
  // Closing the window while words wait writes them first.
  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => () => void (pending.current && saveRef.current()), [])
  const close = () => {
    if (pending.current) void save()
    setOpen(false)
  }

  return (
    <section className="ticket-notes">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label !m-0">notes{appearance ? ` for ${entry.split(' · ')[0]}` : ''}</span>
        <span className="dim text-[length:calc(15px*var(--ft))]">
          {nb ? `in "${nb.title || 'untitled notebook'}", under ${chapter}` : `a notebook is made with the first words`}
        </span>
        <span className="flex-1" />
        {state === 'saving' && <span className="dim">saving...</span>}
        {state === 'saved' && <span className="dim">saved</span>}
        {state === 'error' && <span className="text-danger">not saved</span>}
        {nb && (
          <button type="button" className="link-btn" onClick={() => openOnLookout(nb.id)}>
            the whole notebook
          </button>
        )}
      </div>
      {open ? (
        <>
          <Boundary what="editor">
            <Suspense fallback={<Cube size={28} label="loading the editor" />}>
              <NotebookEditor value={text} onChange={change} compact chapterColors={chapterColors} placeholder={`notes for ${entry}`} />
            </Suspense>
          </Boundary>
          <button type="button" className="btn btn-sm self-start" onClick={close}>
            done
          </button>
        </>
      ) : text.trim() ? (
        <button type="button" className="ticket-notes-text" onClick={() => setOpen(true)} title="write more">
          <span dangerouslySetInnerHTML={{ __html: miniMarkdown(text) }} />
        </button>
      ) : (
        <button type="button" className="btn btn-sm self-start" onClick={() => setOpen(true)}>
          write notes
        </button>
      )}
    </section>
  )
}
