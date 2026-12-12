package server

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	pushgw "pirc.dev/relay/internal/gateway"
	pb "pirc.dev/relay/internal/pb/pirc/v1alpha1"
	"pirc.dev/relay/internal/registry"
)

// How long the gateway gets to push one Live Activity update or end, and
// how many are in flight at once. A push that hangs holds up nothing: the
// frame is answered before it runs, and a handle the gateway has forgotten
// is dropped rather than pushed to again.
const (
	activityTimeout  = 15 * time.Second
	activityInFlight = 8
)

// The events the gateway's /v1/activity takes, as its activityUpdate and
// activityEnd (internal/gateway/apns.go). The relay sends these and no
// others.
const (
	activityEventUpdate = "update"
	activityEventEnd    = "end"
)

// Bounds on what a host may send as activity content. The relay does not
// read the content — the schema belongs to the app and the extension — but
// it keeps a push within what APNs accepts.
const (
	MaxActivityStatusBytes = 64
	MaxActivityDetailBytes = 512
)

// activityPusher sends a session's Live Activity updates and its end to the
// push gateway. Nil without a gateway, as the waker is.
type activityPusher struct {
	s        *Server
	client   *http.Client
	inFlight chan struct{}
}

func newActivityPusher(s *Server) *activityPusher {
	return &activityPusher{
		s:        s,
		client:   &http.Client{Timeout: activityTimeout},
		inFlight: make(chan struct{}, activityInFlight),
	}
}

// push sends one activity push for the session's handle — an update with
// its content state, or an end — without holding up the caller. A handle
// the gateway no longer knows is dropped, as a wake's is.
func (a *activityPusher) push(id sessionID, handle, event string, contentState json.RawMessage) {
	if a == nil || handle == "" {
		return
	}
	select {
	case a.inFlight <- struct{}{}:
	default:
		// All in flight: drop this one. An update comes again with the
		// next announcement, and an end is best-effort.
		return
	}
	go func() {
		defer func() { <-a.inFlight }()
		status, err := pushgw.Activity(context.Background(), a.client, a.s.cfg.PushGateway, handle, event, contentState, Software)
		if err != nil {
			a.s.log.Warn("activity push failed", "err", err)
			return
		}
		if status == http.StatusNotFound || status == http.StatusGone {
			a.s.clearActivityHandle(id, handle)
		}
	}()
}

// clearActivityHandle drops the session's activity handle when it is still
// the one that just failed, so a handle the gateway has forgotten stops
// being pushed to.
func (s *Server) clearActivityHandle(id sessionID, handle string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if se, ok := s.sessions[id]; ok && se.activityHandle == handle {
		se.activityHandle = ""
	}
}

// setActivity registers or clears the Live Activity handle for a session
// and answers it. The handle is the gateway's for the activity's push
// token, opaque to the relay as a push handle is, and is kept in memory
// for the session's life. Only clients send it, and the session must be
// live; registering again replaces the handle. Registering also pushes an
// update the host sent while no handle was registered yet.
func (s *Server) setActivity(c *conn, requestID string, ref *pb.SessionRef, handle string, register bool) *frameError {
	if requestID == "" || len(requestID) > MaxIDBytes {
		return invalid("a request ID is needed, of at most 128 bytes")
	}
	if !validRef(ref) {
		return errBadRef
	}
	if register && (handle == "" || len(handle) > registry.MaxPushHandleBytes) {
		return &frameError{code: pb.ErrorCode_ERROR_CODE_INVALID, msg: registry.ErrHandleSize.Error(), requestID: requestID}
	}
	id := idOf(ref)
	s.mu.Lock()
	se, ok := s.sessions[id]
	if !ok {
		s.mu.Unlock()
		return &frameError{code: pb.ErrorCode_ERROR_CODE_SESSION_NOT_FOUND, msg: errNoSession.msg, requestID: requestID}
	}
	if register {
		se.activityHandle = handle
	} else {
		se.activityHandle = ""
	}
	pending := se.pendingActivity
	se.pendingActivity = nil
	s.mu.Unlock()
	if register {
		s.log.Info("registered a live activity", "label", c.label, "session", ref.GetSessionId())
		if pending != nil {
			// An update that arrived before the handle: push it now.
			s.activity.push(id, handle, activityEventUpdate, pending)
		}
	} else {
		s.log.Info("unregistered a live activity", "label", c.label, "session", ref.GetSessionId())
	}
	c.queue(&pb.Frame{Body: &pb.Frame_ActivityChanged{ActivityChanged: &pb.ActivityChanged{RequestId: requestID}}})
	return nil
}

// activityUpdate takes the Live Activity content a host sends for one of
// its sessions and pushes it on to whoever registered a handle for the
// session. The relay does not read the content: status and detail go to
// the gateway as the app and the extension agreed. A session with no
// handle registered keeps its last update for when the handle arrives.
func (s *Server) activityUpdate(c *conn, u *pb.ActivityUpdate) *frameError {
	ref := u.GetSession()
	if !validRef(ref) {
		return errBadRef
	}
	status, detail := u.GetStatus(), u.GetDetail()
	if len(status) > MaxActivityStatusBytes || len(detail) > MaxActivityDetailBytes {
		return invalid("activity status or detail is too long")
	}
	id := idOf(ref)
	content, _ := json.Marshal(map[string]string{"status": status, "detail": detail})
	s.mu.Lock()
	se, ok := s.sessions[id]
	if !ok || se.owner != c {
		s.mu.Unlock()
		return errNotYours
	}
	se.lastActivity = content
	handle := se.activityHandle
	if handle == "" {
		// The app registers its handle once the activity's push
		// token arrived, which can be after this first update. Keep
		// the last one and push it when the handle arrives.
		se.pendingActivity = content
		s.mu.Unlock()
		return nil
	}
	se.pendingActivity = nil
	s.mu.Unlock()
	s.activity.push(id, handle, activityEventUpdate, content)
	return nil
}

// endContent is the content state an activity's end carries: the last the
// host sent, or a finished one with no detail for a session that never sent
// any. Never empty: the widget cannot decode an empty state.
func endContent(last json.RawMessage) json.RawMessage {
	if len(last) > 0 {
		return last
	}
	content, _ := json.Marshal(map[string]string{"status": "finished", "detail": ""})
	return content
}
