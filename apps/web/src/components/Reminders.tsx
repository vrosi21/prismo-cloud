// Reminders, the way Google Calendar picks them: chips for the usual
// times. null is "default" (the calendar's, else 10 minutes before a timed
// event, at the time of a task, 09:00 for a whole day); [] is none.

const CHOICES: { min: number; label: string }[] = [
  { min: 0, label: 'at the time' },
  { min: 10, label: '10 min' },
  { min: 30, label: '30 min' },
  { min: 60, label: '1 h' },
  { min: 24 * 60, label: '1 day' },
]

export function ReminderChips({ value, onChange, defaultLabel = 'default' }: { value: number[] | null; onChange: (v: number[] | null) => void; defaultLabel?: string }) {
  const toggle = (min: number) => {
    const now = value ?? []
    const next = now.includes(min) ? now.filter((m) => m !== min) : [...now, min].sort((a, b) => a - b)
    onChange(next)
  }
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label="reminders">
      <button type="button" className="chip" aria-pressed={value === null} onClick={() => onChange(null)} title="the calendar's, or Google's usual: 10 min before an event, at a task's time, 09:00 for a whole day">
        {defaultLabel}
      </button>
      <button type="button" className="chip" aria-pressed={value !== null && value.length === 0} onClick={() => onChange([])}>
        none
      </button>
      {CHOICES.map((c) => (
        <button key={c.min} type="button" className="chip" aria-pressed={value?.includes(c.min) ?? false} onClick={() => toggle(c.min)}>
          {c.label}
        </button>
      ))}
    </div>
  )
}
