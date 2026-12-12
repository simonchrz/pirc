package server

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	pb "pirc.dev/relay/internal/pb/pirc/v1alpha1"
	"pirc.dev/relay/internal/registry"
)

// A push gateway that records the Live Activity pushes it is asked to send.
type activityGateway struct {
	t       *testing.T
	url     string
	updates chan activityPush
	mu      sync.Mutex
	status  int
}

type activityPush struct {
	Handle string
	Event  string
	Status string
	Detail string
}

func startActivityGateway(t *testing.T) *activityGateway {
	g := &activityGateway{t: t, updates: make(chan activityPush, 64), status: http.StatusOK}
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Handle       string          `json:"handle"`
			Event        string          `json:"event"`
			ContentState json.RawMessage `json:"contentState"`
		}
		if r.Method != http.MethodPost || r.URL.Path != "/v1/activity" ||
			r.Header.Get("Content-Type") != "application/json" || r.Header.Get("User-Agent") != Software ||
			json.NewDecoder(r.Body).Decode(&body) != nil {
			t.Errorf("unexpected request %s %s %v", r.Method, r.URL, r.Header)
		}
		var cs struct{ Status, Detail string }
		_ = json.Unmarshal(body.ContentState, &cs)
		g.mu.Lock()
		status := g.status
		g.mu.Unlock()
		g.updates <- activityPush{Handle: body.Handle, Event: body.Event, Status: cs.Status, Detail: cs.Detail}
		w.WriteHeader(status)
	}))
	t.Cleanup(ts.Close)
	g.url = ts.URL
	return g
}

// next returns the next activity push, or false when none comes within wait.
func (g *activityGateway) next(wait time.Duration) (activityPush, bool) {
	select {
	case p := <-g.updates:
		return p, true
	case <-time.After(wait):
		return activityPush{}, false
	}
}

func (g *activityGateway) setStatus(code int) {
	g.mu.Lock()
	g.status = code
	g.mu.Unlock()
}

// registerActivity registers a Live Activity handle for a session and waits
// for the relay to confirm it.
func registerActivity(p *peer, session *pb.SessionRef, handle string) {
	p.t.Helper()
	p.send(&pb.Frame{Body: &pb.Frame_RegisterActivity{RegisterActivity: &pb.RegisterActivity{
		RequestId: "a", Session: session, Handle: handle,
	}}})
	if f := p.next(func(f *pb.Frame) bool { return f.GetActivityChanged() != nil || f.GetError() != nil }); f.GetActivityChanged() == nil {
		p.t.Fatalf("register activity: %v", f)
	}
}

func activityUpdateFrame(session *pb.SessionRef, status, detail string) *pb.Frame {
	return &pb.Frame{Body: &pb.Frame_ActivityUpdate{ActivityUpdate: &pb.ActivityUpdate{
		Session: session, Status: status, Detail: detail,
	}}}
}

// A registered session's update is pushed on with its content, untouched.
func TestActivityUpdatePushesContent(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")
	registerActivity(phone, s1, "h-act")

	host.send(activityUpdateFrame(s1, "done", "finished"))
	p, ok := g.next(5 * time.Second)
	if !ok {
		t.Fatal("no activity push")
	}
	if p.Handle != "h-act" || p.Event != "update" || p.Status != "done" || p.Detail != "finished" {
		t.Fatalf("push = %+v", p)
	}
}

// An update that arrives before the handle is kept and pushed when the
// handle is registered: the app registers once the activity's push token
// arrived, which can be after the turn that raised the update ended. The
// last update before the registration is the one pushed.
func TestActivityUpdateBufferedUntilRegister(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")

	host.send(activityUpdateFrame(s1, "done", "finished"))
	host.send(activityUpdateFrame(s1, "later", "question"))
	if p, ok := g.next(100 * time.Millisecond); ok {
		t.Fatalf("pushed before the handle was registered: %+v", p)
	}

	registerActivity(phone, s1, "h-act")
	p, ok := g.next(5 * time.Second)
	if !ok {
		t.Fatal("no buffered push after the register")
	}
	if p.Handle != "h-act" || p.Event != "update" || p.Status != "later" || p.Detail != "question" {
		t.Fatalf("push = %+v", p)
	}
}

// The session's end is pushed as an end, so the activity goes away.
func TestActivityEndOnSessionEnd(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")
	registerActivity(phone, s1, "h-act")

	host.send(&pb.Frame{Body: &pb.Frame_SessionEnd{SessionEnd: &pb.SessionEnd{Session: s1}}})
	p, ok := g.next(5 * time.Second)
	if !ok {
		t.Fatal("no end push")
	}
	// With no content sent, the end still carries one the widget can
	// decode.
	if p.Handle != "h-act" || p.Event != "end" || p.Status != "finished" || p.Detail != "" {
		t.Fatalf("push = %+v", p)
	}
}

// The end carries the last content the host sent, so the widget decodes it.
func TestActivityEndCarriesLastContent(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")
	registerActivity(phone, s1, "h-act")
	host.send(activityUpdateFrame(s1, "failed", "boom"))
	if _, ok := g.next(5 * time.Second); !ok {
		t.Fatal("no update push")
	}

	host.send(&pb.Frame{Body: &pb.Frame_SessionEnd{SessionEnd: &pb.SessionEnd{Session: s1}}})
	p, ok := g.next(5 * time.Second)
	if !ok {
		t.Fatal("no end push")
	}
	if p.Event != "end" || p.Status != "failed" || p.Detail != "boom" {
		t.Fatalf("push = %+v", p)
	}
}

// A session with no activity registered pushes nothing, and its host is not
// told an error.
func TestActivityNoHandlePushesNothing(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))

	host.send(activityUpdateFrame(s1, "done", "finished"))
	host.expectNothing()
	if p, ok := g.next(300 * time.Millisecond); ok {
		t.Fatalf("pushed %+v with no activity registered", p)
	}
}

// Only clients register an activity, and only for a session that is live.
func TestActivityRegisterRefusals(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))

	host.send(&pb.Frame{Body: &pb.Frame_RegisterActivity{RegisterActivity: &pb.RegisterActivity{
		RequestId: "a", Session: s1, Handle: "h",
	}}})
	f := host.next(func(f *pb.Frame) bool { return f.GetError() != nil })
	expectCode(t, f.GetError(), pb.ErrorCode_ERROR_CODE_PERMISSION_DENIED)

	phone := r.registered(registry.RoleClient, "phone")
	missing := ref(host, "nope", "i-2")
	phone.send(&pb.Frame{Body: &pb.Frame_RegisterActivity{RegisterActivity: &pb.RegisterActivity{
		RequestId: "a", Session: missing, Handle: "h",
	}}})
	f = phone.next(func(f *pb.Frame) bool { return f.GetError() != nil })
	expectCode(t, f.GetError(), pb.ErrorCode_ERROR_CODE_SESSION_NOT_FOUND)
}

// Only the session's host sends its content, and the content is bounded.
func TestActivityUpdateRefusals(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")
	registerActivity(phone, s1, "h-act")

	phone.send(activityUpdateFrame(s1, "done", "x"))
	f := phone.next(func(f *pb.Frame) bool { return f.GetError() != nil })
	expectCode(t, f.GetError(), pb.ErrorCode_ERROR_CODE_PERMISSION_DENIED)

	other := r.registered(registry.RoleHost, "other")
	other.send(activityUpdateFrame(s1, "done", "x"))
	f = other.next(func(f *pb.Frame) bool { return f.GetError() != nil })
	expectCode(t, f.GetError(), pb.ErrorCode_ERROR_CODE_SESSION_NOT_FOUND)

	host.send(activityUpdateFrame(s1, "done", strings.Repeat("x", MaxActivityDetailBytes+1)))
	f = host.next(func(f *pb.Frame) bool { return f.GetError() != nil })
	expectCode(t, f.GetError(), pb.ErrorCode_ERROR_CODE_INVALID)
	if p, ok := g.next(300 * time.Millisecond); ok {
		t.Fatalf("pushed %+v for over-long content", p)
	}
}

// Unregistering drops the handle, so later updates push nothing.
func TestActivityUnregisterClears(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")
	registerActivity(phone, s1, "h-act")

	phone.send(&pb.Frame{Body: &pb.Frame_UnregisterActivity{UnregisterActivity: &pb.UnregisterActivity{
		RequestId: "u", Session: s1,
	}}})
	if f := phone.next(func(f *pb.Frame) bool { return f.GetActivityChanged() != nil || f.GetError() != nil }); f.GetActivityChanged() == nil {
		t.Fatalf("unregister: %v", f)
	}
	host.send(activityUpdateFrame(s1, "done", "x"))
	if p, ok := g.next(300 * time.Millisecond); ok {
		t.Fatalf("pushed %+v after unregistering", p)
	}
}

// A handle the gateway has forgotten is dropped, not pushed to again. The
// drop happens after the 410, so updates are sent until none gets through.
func TestActivityGoneDropsHandle(t *testing.T) {
	g := startActivityGateway(t)
	r := startRelayWith(t, func(c *Config) { c.PushGateway = g.url })
	host := r.registered(registry.RoleHost, "desk")
	s1 := ref(host, "s-1", "i-1")
	host.send(announce(s1, "working"))
	phone := r.registered(registry.RoleClient, "phone")
	registerActivity(phone, s1, "h-act")

	g.setStatus(http.StatusGone)
	host.send(activityUpdateFrame(s1, "done", "x"))
	if _, ok := g.next(5 * time.Second); !ok {
		t.Fatal("no push for the first update")
	}
	deadline := time.Now().Add(5 * time.Second)
	for {
		host.send(activityUpdateFrame(s1, "done", "y"))
		if _, ok := g.next(250 * time.Millisecond); !ok {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the handle was never dropped")
		}
	}
}
