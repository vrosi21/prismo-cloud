package api

import (
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"

	"prismocloud/internal/push"
	"prismocloud/internal/store"
)

// Notifications (Web Push). A device that allows them subscribes here; the
// runner (internal/push) sends reminders and the morning brief to it.
//
//   GET    /v1/push/key                  the server's public key, for subscribing
//   GET    /v1/push/devices              the devices that get notifications
//   POST   /v1/push/devices              {endpoint, keys: {p256dh, auth}, label, time_zone}
//   DELETE /v1/push/devices/{id}
//   GET    /v1/push/settings             {time_zone, brief_at}
//   PUT    /v1/push/settings
//   POST   /v1/push/test                 a notification to every device now
//   POST   /v1/push/snooze               {item, minutes, title, body}: again later

// SetPush gives the server its push key and runner (nil: notifications off).
func (s *Server) SetPush(keys *push.Keys, runner *push.Runner) {
	s.pushKeys, s.pushRunner = keys, runner
}

func (s *Server) pushReady(w http.ResponseWriter) bool {
	if s.pushKeys == nil || s.pushRunner == nil {
		writeErr(w, http.StatusServiceUnavailable, "notifications are not set up on this server")
		return false
	}
	return true
}

func (s *Server) pushKey(w http.ResponseWriter, r *http.Request) {
	if s.pushReady(w) {
		writeJSON(w, http.StatusOK, map[string]string{"key": s.pushKeys.Public})
	}
}

func validZone(name string) bool {
	if name == "" || len(name) > 60 {
		return false
	}
	_, err := time.LoadLocation(name)
	return err == nil
}

func (s *Server) addPushDevice(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Endpoint string `json:"endpoint"`
		Keys     struct {
			P256dh string `json:"p256dh"`
			Auth   string `json:"auth"`
		} `json:"keys"`
		Label    string `json:"label"`
		TimeZone string `json:"time_zone"`
	}
	if !decode(w, r, &req) {
		return
	}
	req.Label = strings.TrimSpace(req.Label)
	switch {
	case !strings.HasPrefix(req.Endpoint, "https://") || len(req.Endpoint) > 1000:
		writeErr(w, http.StatusBadRequest, "endpoint is the https address the browser gave")
		return
	case len(req.Keys.P256dh) < 40 || len(req.Keys.P256dh) > 200 || len(req.Keys.Auth) < 10 || len(req.Keys.Auth) > 100:
		writeErr(w, http.StatusBadRequest, "keys are the p256dh and auth the browser gave")
		return
	case utf8.RuneCountInString(req.Label) > 60:
		writeErr(w, http.StatusBadRequest, "a label is at most 60 characters")
		return
	case !validZone(req.TimeZone):
		writeErr(w, http.StatusBadRequest, "time_zone is a name like Europe/Vienna")
		return
	}
	// Refuse a broken key now rather than at the first reminder.
	if _, err := push.Encrypt([]byte("ok"), push.Subscription{Endpoint: req.Endpoint, P256dh: req.Keys.P256dh, Auth: req.Keys.Auth}); err != nil {
		writeErr(w, http.StatusBadRequest, "the browser's keys could not be used")
		return
	}
	sub, err := s.store.AddPushSubscription(r.Context(), who(r).UserID,
		store.PushSubscription{Endpoint: req.Endpoint, P256dh: req.Keys.P256dh, Auth: req.Keys.Auth, Label: req.Label}, req.TimeZone)
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, sub)
}

func (s *Server) listPushDevices(w http.ResponseWriter, r *http.Request) {
	list, err := s.store.ListPushSubscriptions(r.Context(), who(r).UserID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	if list == nil {
		list = []store.PushSubscription{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"devices": list})
}

func (s *Server) deletePushDevice(w http.ResponseWriter, r *http.Request) {
	id := chi.URLParam(r, "id")
	if !isUUID(id) {
		writeErr(w, http.StatusBadRequest, "not a device id")
		return
	}
	if s.itemError(w, r, s.store.DeletePushSubscription(r.Context(), who(r).UserID, id)) {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) getPushSettings(w http.ResponseWriter, r *http.Request) {
	p, err := s.store.GetPushSettings(r.Context(), who(r).UserID)
	if err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

var clock = regexp.MustCompile(`^([01]\d|2[0-3]):[0-5]\d$`)

func (s *Server) putPushSettings(w http.ResponseWriter, r *http.Request) {
	var p store.PushSettings
	if !decode(w, r, &p) {
		return
	}
	if !validZone(p.TimeZone) {
		writeErr(w, http.StatusBadRequest, "time_zone is a name like Europe/Vienna")
		return
	}
	if p.BriefAt != nil && !clock.MatchString(*p.BriefAt) {
		writeErr(w, http.StatusBadRequest, "brief_at is a time like 07:00, or null for none")
		return
	}
	if err := s.store.PutPushSettings(r.Context(), who(r).UserID, p); err != nil {
		serverError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, p)
}

func (s *Server) testPush(w http.ResponseWriter, r *http.Request) {
	if !s.pushReady(w) {
		return
	}
	n := s.pushRunner.SendAll(r.Context(), who(r).UserID, push.Message{
		Title: "prismo is here",
		Body:  "notifications work on this device",
		Tag:   "test",
		URL:   "/",
	}, true)
	writeJSON(w, http.StatusOK, map[string]int{"delivered": n})
}

func (s *Server) snoozePush(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Item    string `json:"item"`
		Minutes int    `json:"minutes"`
		Title   string `json:"title"`
		Body    string `json:"body"`
	}
	if !decode(w, r, &req) {
		return
	}
	if req.Minutes < 1 || req.Minutes > 24*60 {
		writeErr(w, http.StatusBadRequest, "minutes is 1 to 1440")
		return
	}
	var item *string
	if req.Item != "" {
		if !isUUID(req.Item) {
			writeErr(w, http.StatusBadRequest, "item is an item id")
			return
		}
		it, err := s.store.GetItem(r.Context(), who(r).UserID, req.Item)
		if s.itemError(w, r, err) {
			return
		}
		item, req.Title = &it.ID, it.Title
	}
	req.Title = cut(strings.TrimSpace(req.Title), 200)
	if req.Title == "" {
		req.Title = "reminder"
	}
	err := s.store.QueuePush(r.Context(), who(r).UserID, item, time.Now().Add(time.Duration(req.Minutes)*time.Minute), req.Title, cut(req.Body, 500))
	if err != nil {
		serverError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
