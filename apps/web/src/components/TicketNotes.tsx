import type { Item } from '../api'
import type { Occurrence } from '../lib/days'

// Notes for one appearance of a ticket (Phase 5 of the plan fills this in).
export function TicketNotes(_: { item: Item; appearance: Occurrence | null }) {
  return null
}
