import { useState, type ReactNode } from 'react'
import { Twist } from './sprites'

// A section of a side panel that folds away: its title with a twist, how
// many things are in it, a button of its own on the right. Open or folded
// is remembered per section.

function remembered(id: string): boolean {
  try {
    return localStorage.getItem(`prismo.side.${id}`) !== 'shut'
  } catch {
    return true
  }
}

export function SideSection({ id, title, count, action, children }: { id: string; title: string; count?: number; action?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => remembered(id))
  const toggle = () => {
    setOpen(!open)
    try {
      localStorage.setItem(`prismo.side.${id}`, open ? 'shut' : 'open')
    } catch {
      /* not remembered */
    }
  }
  return (
    <section className="side-section" data-open={open || undefined}>
      <div className="side-section-head">
        <button type="button" className="side-section-toggle" aria-expanded={open} onClick={toggle}>
          <Twist open={open} />
          <span className="label !m-0">{title}</span>
          {count !== undefined && <span className="dim">{count}</span>}
        </button>
        {open && action}
      </div>
      {open && <div className="side-section-body">{children}</div>}
    </section>
  )
}
