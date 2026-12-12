package gateway

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// A Live Activity handle carries the activity kind and opens as one; a
// handle made before kinds existed reads as a device.
func TestActivityHandle(t *testing.T) {
	s := sealer(t)
	act := apnsTarget
	act.Kind = KindActivity
	h, err := s.Seal(act)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := s.Open(h); err != nil || got != act {
		t.Fatalf("opened %+v %v", got, err)
	}
	h0, _ := s.Seal(apnsTarget)
	got0, err := s.Open(h0)
	if err != nil || got0.Kind != KindDevice {
		t.Fatalf("an old handle's kind is %q, %v", got0.Kind, err)
	}
}

// SendActivity puts the Live Activity headers and payload on the wire:
// push-type liveactivity, the app's activity topic, and the event with
// the app's content state under a fresh timestamp.
func TestAPNsSendActivity(t *testing.T) {
	var mu sync.Mutex
	var calls []apnsCall
	status, reason := http.StatusOK, ""
	stub := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		mu.Lock()
		calls = append(calls, apnsCall{path: "act" + r.URL.Path, header: r.Header, payload: string(b)})
		st, re := status, reason
		mu.Unlock()
		w.WriteHeader(st)
		if re != "" {
			fmt.Fprintf(w, `{"reason":%q}`, re)
		}
	}))
	defer stub.Close()
	k, pemKey := p8(t)
	parsed, err := ParseP8(pemKey)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Unix(1_800_000_000, 0)
	a := &APNsSender{KeyID: "KEY123", TeamID: "TEAM45", Key: parsed, Client: stub.Client(), Production: stub.URL, Now: func() time.Time { return now }}

	cs := json.RawMessage(`{"status":"working","detail":"make test"}`)
	if err := a.SendActivity(context.Background(), apnsTarget, "update", cs); err != nil {
		t.Fatal(err)
	}
	c := calls[0]
	if c.path != "act/3/device/"+apnsTarget.Token {
		t.Fatalf("path %s", c.path)
	}
	for h, want := range map[string]string{
		"apns-push-type": "liveactivity",
		"apns-priority":  "10",
		"apns-topic":     "dev.pirc.app.push-type.liveactivity",
	} {
		if got := c.header.Get(h); got != want {
			t.Errorf("%s: %q, not %q", h, got, want)
		}
	}
	var p struct {
		APS struct {
			Timestamp    int64           `json:"timestamp"`
			Event        string          `json:"event"`
			ContentState json.RawMessage `json:"content-state"`
		} `json:"aps"`
	}
	if err := json.Unmarshal([]byte(c.payload), &p); err != nil {
		t.Fatalf("payload %s: %v", c.payload, err)
	}
	if p.APS.Timestamp != now.Unix() || p.APS.Event != "update" {
		t.Fatalf("payload %s", c.payload)
	}
	var state map[string]any
	if err := json.Unmarshal(p.APS.ContentState, &state); err != nil || state["status"] != "working" || state["detail"] != "make test" {
		t.Fatalf("content state %s (%v)", p.APS.ContentState, err)
	}
	claims := verifyES256(t, strings.TrimPrefix(c.header.Get("authorization"), "bearer "), &k.PublicKey)
	if claims["iss"] != "TEAM45" || claims["iat"] != float64(now.Unix()) {
		t.Fatalf("claims %v", claims)
	}

	// An end carries the final content state and the end event.
	mu.Lock()
	calls = nil
	mu.Unlock()
	if err := a.SendActivity(context.Background(), apnsTarget, "end", json.RawMessage(`{"status":"done"}`)); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(calls[0].payload, `"event":"end"`) {
		t.Fatalf("end payload %s", calls[0].payload)
	}
	// It is dismissed at once; an update is not dismissed at all.
	if !strings.Contains(calls[0].payload, fmt.Sprintf(`"dismissal-date":%d`, now.Unix())) {
		t.Fatalf("end payload without dismissal-date: %s", calls[0].payload)
	}
	if strings.Contains(c.payload, "dismissal-date") {
		t.Fatalf("update payload with dismissal-date: %s", c.payload)
	}

	// Gone the way a wake is: 410, or 400 BadDeviceToken.
	mu.Lock()
	status, reason = http.StatusGone, "Unregistered"
	mu.Unlock()
	if err := a.SendActivity(context.Background(), apnsTarget, "update", cs); !errors.Is(err, errGone) {
		t.Fatalf("gone: %v", err)
	}
}

// activitySender is a Sender that also serves Live Activities, so the
// gateway's /v1/activity can be tested without a real APNs key.
type activitySender struct {
	mu   sync.Mutex
	acts []activityCall
	err  error
}

type activityCall struct {
	t            Target
	event        string
	contentState json.RawMessage
}

func (f *activitySender) Send(_ context.Context, _ Target) error { return nil }

func (f *activitySender) SendActivity(_ context.Context, t Target, event string, cs json.RawMessage) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.acts = append(f.acts, activityCall{t, event, cs})
	return f.err
}

func (f *activitySender) sent() []activityCall {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]activityCall(nil), f.acts...)
}

// The /v1/activity endpoint updates and ends an activity handle, and
// refuses everything that is not one.
func TestActivityEndpoint(t *testing.T) {
	sender := &activitySender{}
	g, err := New(Config{
		Sealer: sealer(t),
		APNs:   sender,
		Apps:   []string{"dev.pirc.app"},
		Now:    func() time.Time { return time.Unix(1_800_000_000, 0) },
		Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
	})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(g.Handler())
	defer srv.Close()
	post := func(path string, body any) int {
		b, _ := json.Marshal(body)
		resp, err := http.Post(srv.URL+path, "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		io.Copy(io.Discard, resp.Body)
		return resp.StatusCode
	}
	register := func(body map[string]string) string {
		b, _ := json.Marshal(body)
		resp, err := http.Post(srv.URL+"/v1/register", "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		var out map[string]string
		json.NewDecoder(resp.Body).Decode(&out)
		if out["handle"] == "" {
			t.Fatalf("register %v: %v", body, out)
		}
		return out["handle"]
	}

	actBody := map[string]string{"platform": "apns", "token": apnsTarget.Token, "environment": "production", "app": "dev.pirc.app", "kind": "activity"}
	h := register(actBody)
	cs := `{"status":"working","detail":"make test"}`

	if status := post("/v1/activity", map[string]any{"handle": h, "event": "update", "contentState": json.RawMessage(cs)}); status != http.StatusOK {
		t.Fatalf("activity update: %d", status)
	}
	acts := sender.sent()
	if len(acts) != 1 || acts[0].event != "update" || acts[0].t.Kind != KindActivity || acts[0].t.Token != apnsTarget.Token {
		t.Fatalf("sent %+v", acts)
	}
	var state map[string]any
	json.Unmarshal(acts[0].contentState, &state)
	if state["status"] != "working" || state["detail"] != "make test" {
		t.Fatalf("content state %s", acts[0].contentState)
	}

	// An end, with the final content state.
	if status := post("/v1/activity", map[string]any{"handle": h, "event": "end", "contentState": json.RawMessage(`{"status":"done"}`)}); status != http.StatusOK {
		t.Fatalf("activity end: %d", status)
	}
	if acts = sender.sent(); acts[1].event != "end" {
		t.Fatalf("end %+v", acts[1])
	}

	// A device handle is no activity handle.
	devH := register(map[string]string{"platform": "apns", "token": apnsTarget.Token, "environment": "production", "app": "dev.pirc.app"})
	if status := post("/v1/activity", map[string]any{"handle": devH, "event": "update", "contentState": json.RawMessage(cs)}); status != http.StatusBadRequest {
		t.Fatalf("a device handle: %d", status)
	}
	// A handle this key did not make is gone.
	if status := post("/v1/activity", map[string]string{"handle": "nonsense", "event": "update"}); status != http.StatusGone {
		t.Fatalf("an unknown handle: %d", status)
	}
	// An event that is neither update nor end is refused.
	if status := post("/v1/activity", map[string]string{"handle": h, "event": "start"}); status != http.StatusBadRequest {
		t.Fatalf("a bad event: %d", status)
	}
	// A token the push service no longer knows comes back as gone.
	sender.mu.Lock()
	sender.err = errGone
	sender.mu.Unlock()
	if status := post("/v1/activity", map[string]any{"handle": h, "event": "update", "contentState": json.RawMessage(cs)}); status != http.StatusGone {
		t.Fatalf("a gone token: %d", status)
	}
}

// A bad kind at registration is refused, and a kind an old relay never
// sent still registers as a device.
func TestRegisterKind(t *testing.T) {
	s := sealer(t)
	g, err := New(Config{Sealer: s, APNs: &activitySender{}, Apps: []string{"dev.pirc.app"}, Now: func() time.Time { return time.Unix(1_800_000_000, 0) }, Logger: slog.New(slog.NewTextHandler(io.Discard, nil))})
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(g.Handler())
	defer srv.Close()
	postKind := func(kind string) int {
		body := map[string]string{"platform": "apns", "token": apnsTarget.Token, "environment": "production", "app": "dev.pirc.app"}
		if kind != "" {
			body["kind"] = kind
		}
		b, _ := json.Marshal(body)
		resp, err := http.Post(srv.URL+"/v1/register", "application/json", bytes.NewReader(b))
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		io.Copy(io.Discard, resp.Body)
		return resp.StatusCode
	}
	if status := postKind("nonsense"); status != http.StatusBadRequest {
		t.Fatalf("a bad kind: %d", status)
	}
	if status := postKind(""); status != http.StatusOK {
		t.Fatalf("no kind: %d", status)
	}
	if status := postKind("device"); status != http.StatusOK {
		t.Fatalf("device kind: %d", status)
	}
	if status := postKind("activity"); status != http.StatusOK {
		t.Fatalf("activity kind: %d", status)
	}
}
