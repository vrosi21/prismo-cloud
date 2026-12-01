import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { historyState, onHistoryDone, redo, undo } from '../lib/history'
import { typing } from '../lib/spatial'
import { useStore } from '../lib/store'

/**
 * Undo and redo, for tasks and events (lib/history.ts): two arrows in the
 * top bar, and Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z. Not while typing (the text
 * has its own undo), and not on a board, which undoes its own canvas.
 */
export function HistoryButtons() {
  const qc = useQueryClient()
  const h = useStore(historyState)
  useEffect(() => onHistoryDone(() => void qc.invalidateQueries({ queryKey: ['items'] })), [qc])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || !(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k !== 'z' && k !== 'y') return
      if (typing(document.activeElement)) return
      // A board on the wall faced, with nothing open over it, undoes itself.
      if (document.querySelector('.wall[data-state="faced"] .board') && !document.querySelector('.item-drawer')) return
      e.preventDefault()
      if (k === 'y' || e.shiftKey) void redo()
      else void undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="history-buttons" role="group" aria-label="undo and redo">
      <button type="button" className="btn btn-sm" disabled={!h.undo || h.busy} onClick={() => void undo()} aria-label={h.undo ? `undo: ${h.undo}` : 'nothing to undo'} title={h.undo ? `undo: ${h.undo} (ctrl+z)` : 'nothing to undo'}>
        ↶
      </button>
      <button type="button" className="btn btn-sm" disabled={!h.redo || h.busy} onClick={() => void redo()} aria-label={h.redo ? `redo: ${h.redo}` : 'nothing to redo'} title={h.redo ? `redo: ${h.redo} (ctrl+y)` : 'nothing to redo'}>
        ↷
      </button>
    </div>
  )
}
