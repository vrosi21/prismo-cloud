package api

import (
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"prismocloud/internal/store"
)

// Types of tickets: deadline, call, exam... Each has a colour, a card style
// and the notebook chapter its notes go under; items carry "type:<key>".
//
//   GET    /v1/types         every type; the first time, the usual ones are
//                            filled in, and a type the items use but nobody
//                            named gets a plain entry of its own
//   PUT    /v1/types/{key}   {name, color, style, chapter, sort}
//   DELETE /v1/types/{key}   the items keep their tag

var typeKey = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,39}$`)

var typeStyles = map[string]bool{"bar": true, "fill": true, "outline": true, "underline": true, "dot": true}

func colour(n int) *int { return &n }

// The usual types, as Google Calendar has none of them: the user's own
// words ("lab call", "lab submission") and DSAI's.
var defaultTypes = []store.ItemType{
	{Key: "deadline", Name: "deadline", Color: colour(2), Style: "bar", Sort: 10},
	{Key: "call", Name: "call", Color: colour(5), Style: "dot", Sort: 20},
	{Key: "event", Name: "event", Style: "bar", Sort: 30},
	{Key: "exam", Name: "final exam", Color: colour(1), Style: "fill", Chapter: "Exams", Sort: 40},
	{Key: "midterm", Name: "midterm", Color: colour(1), Style: "fill", Chapter: "Exams", Sort: 41},
	{Key: "test", Name: "test", Color: colour(2), Style: "outline", Chapter: "Tests", Sort: 50},
	{Key: "reading-test", Name: "reading test", Color: colour(2), Style: "outline", Chapter: "Tests", Sort: 51},
	{Key: "lab", Name: "lab call", Color: colour(5), Style: "bar", Chapter: "Labs", Sort: 60},
	{Key: "lab-report", Name: "lab submission", Color: colour(2), Style: "bar", Chapter: "Lab reports", Sort: 61},
	{Key: "consultation", Name: "consultation", Color: colour(4), Style: "dot", Chapter: "Consultations", Sort: 70},
	{Key: "seminar", Name: "seminar", Color: colour(3), Style: "underline", Chapter: "Seminar", Sort: 80},
	{Key: "presentation", Name: "presentation", Color: colour(3), Style: "underline", Chapter: "Seminar", Sort: 81},
	{Key: "project", Name: "project", Color: colour(6), Style: "bar", Chapter: "Project", Sort: 90, Progress: true},
	{Key: "appointment", Name: "appointment", Color: colour(6), Style: "outline", Sort: 100},
	{Key: "errand", Name: "errand", Color: colour(3), Style: "underline", Sort: 110},
	{Key: "workout", Name: "workout", Color: colour(4), Style: "underline", Sort: 120},
}

func (s *Server) listTypes(w http.ResponseWriter, r *http.Request) {
	owner := who(r).UserID
	list, err := s.store.ListTypes(r.Context(), owner)
	if err != nil {
		serverError(w, r, err)
		return
	}
	// Every type in use has an entry, and an empty list gets the usual ones.
	used, err := s.store.TypesUsed(r.Context(), owner)
	if err != nil {
		serverError(w, r, err)
		return
	}
	have := map[string]bool{}
	for _, t := range list {
		have[t.Key] = true
	}
	var missing []store.ItemType
	if len(list) == 0 {
		missing = append(missing, defaultTypes...)
		for _, t := range defaultTypes {
			have[t.Key] = true
		}
	}
	for i, k := range used {
		if !have[k] && typeKey.MatchString(k) {
			missing = append(missing, store.ItemType{Key: k, Name: strings.ReplaceAll(k, "-", " "), Style: "bar", Sort: 200 + i})
		}
	}
	if len(missing) > 0 {
		if err := s.store.SeedTypes(r.Context(), owner, missing); err != nil {
			serverError(w, r, err)
			return
		}
		if list, err = s.store.ListTypes(r.Context(), owner); err != nil {
			serverError(w, r, err)
			return
		}
	}
	if list == nil {
		list = []store.ItemType{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"types": list})
}

// checkType says what is wrong with a type, or "".
func checkType(t *store.ItemType) string {
	t.Name = strings.TrimSpace(t.Name)
	t.Chapter = strings.TrimSpace(t.Chapter)
	switch {
	case !typeKey.MatchString(t.Key):
		return "a type's key is lower case letters, digits and -, at most 40"
	case t.Name == "" || utf8.RuneCountInString(t.Name) > 40:
		return "a type needs a name of at most 40 characters"
	case t.Color != nil && (*t.Color < 1 || *t.Color > 6):
		return "color is 1 to 6, or null"
	case !typeStyles[t.Style]:
		return fmt.Sprintf("style is bar, fill, outline, underline or dot, not %q", t.Style)
	case utf8.RuneCountInString(t.Chapter) > 40:
		return "a chapter is at most 40 characters"
	}
	return ""
}

func (s *Server) putType(w http.ResponseWriter, r *http.Request) {
	var t store.ItemType
	if !decode(w, r, &t) {
		return
	}
	t.Key = chi.URLParam(r, "key")
	if t.Style == "" {
		t.Style = "bar"
	}
	if bad := checkType(&t); bad != "" {
		writeErr(w, http.StatusBadRequest, bad)
		return
	}
	if err := s.store.PutType(r.Context(), who(r).UserID, t); err != nil {
		serverError(w, r, err)
		return
	}
	s.record(r, fmt.Sprintf("set type %q (%s)", t.Key, t.Name))
	writeJSON(w, http.StatusOK, t)
}

func (s *Server) deleteType(w http.ResponseWriter, r *http.Request) {
	key := chi.URLParam(r, "key")
	if !typeKey.MatchString(key) {
		writeErr(w, http.StatusBadRequest, "not a type key")
		return
	}
	if err := s.store.DeleteType(r.Context(), who(r).UserID, key); err != nil {
		serverError(w, r, err)
		return
	}
	s.record(r, fmt.Sprintf("removed type %q", key))
	w.WriteHeader(http.StatusNoContent)
}
