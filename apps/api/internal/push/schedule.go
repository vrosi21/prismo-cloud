package push

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"prismocloud/internal/store"
)

// When to remind, the way Google Calendar does by default: a timed event
// 10 minutes before, a timed task at its time, anything with a day but no
// time at 09:00 that day. An item's own reminders beat its calendar's,
// which beat these. The days and times of items are wall-clock times in
// the owner's time zone.

const (
	dayLayout = "2006-01-02"
	// Something with a day and no time "starts" here, for its reminders.
	allDayAt = "09:00"
)

// Appearance is one day an item happens on: a repeating item has many.
type Appearance struct {
	Item  store.Item
	Date  string // the day it falls on, after any exception
	Orig  string // the day it would have had (what exceptions are keyed by)
	Title string
	Time  *string
	Mins  *int
}

// nth is the n-th day of a repeat, or false where it does not exist (no
// 31st in November): skipped, as the calendar skips it.
func nth(base time.Time, repeat *string, n int) (time.Time, bool) {
	if repeat == nil {
		return base, n == 0
	}
	switch *repeat {
	case "daily":
		return base.AddDate(0, 0, n), true
	case "weekly":
		return base.AddDate(0, 0, 7*n), true
	case "monthly":
		d := base.AddDate(0, n, 0)
		return d, d.Day() == base.Day()
	case "yearly":
		d := base.AddDate(n, 0, 0)
		return d, d.Day() == base.Day()
	}
	return base, n == 0
}

// Appearances lists the days an item falls on from..to (both included),
// with its exceptions: moved, renamed, retimed or skipped. The same rules
// as the calendar's (apps/web/src/lib/days.ts occurrences).
func Appearances(it store.Item, from, to string) []Appearance {
	if it.Date == nil {
		return nil
	}
	base, err := time.Parse(dayLayout, *it.Date)
	if err != nil {
		return nil
	}
	lo, _ := time.Parse(dayLayout, from)
	// A moved appearance can come from a few days away.
	lo = lo.AddDate(0, 0, -31)
	step := map[string]int{"daily": 1, "weekly": 7, "monthly": 28, "yearly": 365}
	n := 0
	if it.Repeat != nil && lo.After(base) {
		n = max(0, int(lo.Sub(base).Hours()/24)/step[*it.Repeat]-1)
	}
	hi := addDays(to, 31)
	var out []Appearance
	for guard := 0; guard < 2000; guard, n = guard+1, n+1 {
		d, ok := nth(base, it.Repeat, n)
		if !ok {
			if it.Repeat == nil {
				break
			}
			continue
		}
		orig := d.Format(dayLayout)
		if orig > hi {
			break
		}
		if it.RepeatUntil != nil && orig > *it.RepeatUntil {
			break
		}
		a := Appearance{Item: it, Date: orig, Orig: orig, Title: it.Title, Time: it.Time, Mins: it.Minutes}
		skip := false
		if x, has := it.Exceptions[orig]; has && it.Repeat != nil {
			// Ticked off, this appearance needs no reminder either.
			skip = x.Skip || x.Done
			if x.Date != nil {
				a.Date = *x.Date
			}
			if x.Title != nil {
				a.Title = *x.Title
			}
			if x.Time != nil {
				a.Time = x.Time
			}
			if x.Minutes != nil {
				a.Mins = x.Minutes
			}
		}
		if !skip && a.Date >= from && a.Date <= to {
			out = append(out, a)
		}
		if it.Repeat == nil {
			break
		}
	}
	return out
}

func addDays(day string, n int) string {
	d, err := time.Parse(dayLayout, day)
	if err != nil {
		return day
	}
	return d.AddDate(0, 0, n).Format(dayLayout)
}

// Start is when an appearance begins, in loc: its time, or 09:00.
func (a Appearance) Start(loc *time.Location) (time.Time, error) {
	at := allDayAt
	if a.Time != nil {
		at = *a.Time
	}
	return time.ParseInLocation(dayLayout+" 15:04", a.Date+" "+at, loc)
}

// Offsets are the minutes before an appearance to remind of it.
func Offsets(a Appearance, calendars map[string]store.Calendar) []int32 {
	if a.Item.Reminders != nil {
		return a.Item.Reminders
	}
	for _, t := range a.Item.Tags {
		if strings.Contains(t, ":") {
			continue
		}
		if c, ok := calendars[t]; ok && c.Reminders != nil {
			return c.Reminders
		}
	}
	if a.Time != nil && a.Item.Kind == "event" {
		return []int32{10}
	}
	return []int32{0}
}

// Firing is one reminder due now.
type Firing struct {
	Appearance Appearance
	Starts     time.Time
	Offset     int32
}

// Due lists the reminders whose moment came in the last window (a server
// that was down a short while still sends them; older ones are left).
func Due(items []store.Item, calendars map[string]store.Calendar, loc *time.Location, now time.Time, window time.Duration) []Firing {
	today := now.In(loc).Format(dayLayout)
	var out []Firing
	for _, it := range items {
		if it.Kind != "task" && it.Kind != "event" {
			continue
		}
		if it.DeletedAt != nil || (it.Status != nil && *it.Status == "done") {
			continue
		}
		// Reminders reach at most four weeks ahead.
		for _, a := range Appearances(it, addDays(today, -1), addDays(today, 29)) {
			start, err := a.Start(loc)
			if err != nil {
				continue
			}
			for _, off := range Offsets(a, calendars) {
				at := start.Add(-time.Duration(off) * time.Minute)
				if !at.After(now) && now.Sub(at) < window {
					out = append(out, Firing{Appearance: a, Starts: start, Offset: off})
				}
			}
		}
	}
	return out
}

// Message is what a notification says, and where a tap goes.
type Message struct {
	Title   string   `json:"title"`
	Body    string   `json:"body"`
	Tag     string   `json:"tag"`
	URL     string   `json:"url"`
	Item    string   `json:"item,omitempty"`
	Actions []Action `json:"actions,omitempty"`
}

type Action struct {
	Action string `json:"action"`
	Title  string `json:"title"`
}

// Describe writes the notification for a firing.
func Describe(f Firing, loc *time.Location, now time.Time) Message {
	a := f.Appearance
	var body string
	switch {
	case a.Time == nil:
		body = "today"
		if a.Date != now.In(loc).Format(dayLayout) {
			body = f.Starts.Format("Mon 2 Jan")
		}
		if a.Item.EndDate != nil && *a.Item.EndDate != a.Date {
			body += ", for some days"
		}
	case a.Item.Kind == "task":
		body = "due " + *a.Time
	default:
		body = *a.Time
		if a.Mins != nil {
			body += "–" + f.Starts.Add(time.Duration(*a.Mins)*time.Minute).Format("15:04")
		}
	}
	if f.Offset > 0 {
		body += " · " + inWords(f.Offset)
	}
	m := Message{
		Title: a.Title,
		Body:  body,
		Tag:   a.Item.ID + "@" + a.Orig,
		URL:   "/?open=" + a.Item.ID,
		Item:  a.Item.ID,
	}
	if a.Item.Kind == "task" {
		m.Actions = append(m.Actions, Action{"done", "done"})
	}
	m.Actions = append(m.Actions, Action{"snooze", "in 10 min"})
	return m
}

func inWords(minutes int32) string {
	switch {
	case minutes%(24*60) == 0:
		if minutes == 24*60 {
			return "tomorrow"
		}
		return fmt.Sprintf("in %d days", minutes/(24*60))
	case minutes%60 == 0:
		if minutes == 60 {
			return "in 1 hour"
		}
		return fmt.Sprintf("in %d hours", minutes/60)
	}
	return fmt.Sprintf("in %d min", minutes)
}

// Brief is the morning message: what is on today, and what is late.
func Brief(items []store.Item, loc *time.Location, now time.Time) Message {
	today := now.In(loc).Format(dayLayout)
	type line struct {
		at   string
		text string
	}
	var lines []line
	late := 0
	for _, it := range items {
		if (it.Kind != "task" && it.Kind != "event") || it.DeletedAt != nil || (it.Status != nil && *it.Status == "done") {
			continue
		}
		if it.Kind == "task" && it.Repeat == nil && it.Date != nil && *it.Date < today {
			late++
			continue
		}
		for _, a := range Appearances(it, today, today) {
			at := ""
			if a.Time != nil {
				at = *a.Time
			}
			text := a.Title
			if at != "" {
				text = at + " " + text
			}
			lines = append(lines, line{at, text})
		}
	}
	sort.SliceStable(lines, func(i, j int) bool { return lines[i].at < lines[j].at })
	m := Message{Tag: "brief-" + today, URL: "/"}
	switch len(lines) {
	case 0:
		m.Title = "today is free"
	case 1:
		m.Title = "today: 1 thing"
	default:
		m.Title = fmt.Sprintf("today: %d things", len(lines))
	}
	var parts []string
	for i, l := range lines {
		if i == 4 {
			parts = append(parts, fmt.Sprintf("+%d more", len(lines)-4))
			break
		}
		parts = append(parts, l.text)
	}
	if late > 0 {
		parts = append(parts, fmt.Sprintf("%d late", late))
	}
	m.Body = strings.Join(parts, " · ")
	if m.Body == "" {
		m.Body = "nothing on the calendar"
	}
	return m
}
