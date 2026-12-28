package daemon

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"

	sessionsapp "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/httpx"
)

// maxWait bounds one wait; a longer one is asked again.
const maxWait = time.Hour

// delegateRoutes mounts the commands' routes on the local socket.
func (d *Daemon) delegateRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions/{id}/children", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.ChildRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		child, err := d.Children.Delegate(r.Context(), sessionsapp.DelegateInput{
			Parent: r.PathValue("id"), Agent: sessionsdomain.Agent(in.Agent), Task: in.Task, Name: in.Name,
			Repo: in.Repo, BaseBranch: in.Base, Here: in.Here, OutliveParent: in.OutliveParent, Quiet: in.Quiet, Keep: in.Keep,
		})
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, localapi.ChildOf(child))
	})
	router.HandleFunc("POST /v1/sessions/{id}/keep", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.KeepRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		session, err := d.Sessions.Keep(r.PathValue("id"), in.Keep)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, localapi.ChildOf(session))
	})
	router.HandleFunc("GET /v1/sessions/{id}/children", func(w http.ResponseWriter, r *http.Request) error {
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"children": localapi.ChildrenOf(d.Children.Of(r.PathValue("id")))})
	})
	router.HandleFunc("POST /v1/sessions/{id}/messages", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.TextRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		told, err := d.Children.Tell(r.Context(), r.PathValue("id"), in.Text)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, told)
	})
	router.HandleFunc("POST /v1/sessions/{id}/report", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.TextRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		told, err := d.Children.Report(r.Context(), r.PathValue("id"), in.Text)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, told)
	})
	router.HandleFunc("POST /v1/sessions/{id}/wait", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.WaitRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		timeout := time.Duration(in.TimeoutSeconds) * time.Second
		if timeout <= 0 || timeout > maxWait {
			timeout = maxWait
		}
		ctx, cancel := context.WithTimeout(r.Context(), timeout)
		defer cancel()
		children, err := d.Children.Wait(ctx, r.PathValue("id"), in.Children)
		settled := err == nil
		if err != nil && !errors.Is(err, context.DeadlineExceeded) {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, map[string]any{"settled": settled, "children": localapi.ChildrenOf(children)})
	})
}

// shareRoutes mounts `runner sessions send-file`'s route on the local socket.
// The file is any regular file the runner's user can read: the agent runs as
// that user and could copy any of them into its checkout, so a narrower rule
// would not keep anything from the person, who is the one it is shown to.
func (d *Daemon) shareRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions/{id}/files", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.ShareRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		if !filepath.IsAbs(in.Path) {
			return sessionsdomain.ErrShare.WithDetail("the path %q is not absolute", in.Path)
		}
		session, err := d.Sessions.Get(r.PathValue("id"))
		if err != nil {
			return err
		}
		shared, err := sessions.ShareFile(d.Paths.Files(), session.ID, filepath.Clean(in.Path), in.Caption, time.Now())
		if err != nil {
			return err
		}
		// What the file is, for bots; a runner with no link still shows it
		// in the chat, so this never refuses the share.
		if _, err := d.Sessions.FileShared(session.ID, sessionsdomain.SharedFile{
			ID: shared.ID, Name: shared.Name, MediaType: shared.MediaType, Size: shared.Size,
			Caption: shared.Caption, HasPreview: shared.Preview != nil,
		}); err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, localapi.SharedFile{
			ID: shared.ID, Name: shared.Name, MediaType: shared.MediaType, Size: shared.Size,
			Preview: shared.Preview != nil || shared.Text != nil,
		})
	})
}

// notifyRoutes mounts `runner sessions notify`'s route on the local socket.
func (d *Daemon) notifyRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions/{id}/notify", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.TextRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		notice, err := d.Sessions.Notify(r.PathValue("id"), in.Text)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, notice)
	})
}

// watchRoutes mounts `runner sessions watch-pr`'s route on the local socket.
func (d *Daemon) watchRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions/{id}/pulls", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.WatchPullRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		watch, err := d.Sessions.WatchPull(r.PathValue("id"), in.Repo, in.Number, in.Watch)
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusOK, watch)
	})
}

// visualRoutes mounts `runner sessions show`'s route on the local socket.
// A spec the runner finds wrong is refused with each fault by its path
// (`sessions.CheckVisual`); one it takes goes in the chat beside the
// session's shared files.
func (d *Daemon) visualRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions/{id}/visuals", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.VisualRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		if problems := sessions.CheckVisual(in.Visual); len(problems) > 0 {
			return sessionsdomain.ErrVisual.WithDetail("%s", strings.Join(problems, "\n"))
		}
		session, err := d.Sessions.Get(r.PathValue("id"))
		if err != nil {
			return err
		}
		entry, err := sessions.SaveVisual(d.Paths.Files(), session.ID, in.Visual, time.Now())
		if err != nil {
			return sessionsdomain.ErrVisual.WithDetail("%v", err)
		}
		var spec struct {
			Title  string            `json:"title"`
			Blocks []json.RawMessage `json:"blocks"`
		}
		_ = json.Unmarshal(in.Visual, &spec)
		return httpx.WriteJSON(w, http.StatusCreated, localapi.Visual{ID: entry.ID, Title: spec.Title, Blocks: len(spec.Blocks)})
	})
}

// wakeRoutes mounts `runner sessions wake-in`'s route on the local socket.
func (d *Daemon) wakeRoutes(router *httpx.Router) {
	router.HandleFunc("POST /v1/sessions/{id}/wakes", func(w http.ResponseWriter, r *http.Request) error {
		var in localapi.WakeRequest
		if err := httpx.DecodeJSON(r, &in); err != nil {
			return err
		}
		wake, err := d.Sessions.WakeLater(r.PathValue("id"), time.Duration(in.DelaySeconds)*time.Second, in.Text, time.Now())
		if err != nil {
			return err
		}
		return httpx.WriteJSON(w, http.StatusCreated, wake)
	})
}
