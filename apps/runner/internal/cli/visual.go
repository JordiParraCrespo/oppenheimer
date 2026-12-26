package cli

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// ShowVisual shows the person a visual in this session's chat, from a spec
// in a file, or on standard input when the path is "-".
func (d Delegation) ShowVisual(ctx context.Context, path string) error {
	var spec []byte
	var err error
	if path == "-" {
		spec, err = io.ReadAll(io.LimitReader(os.Stdin, sessions.VisualMax+1))
	} else {
		spec, err = os.ReadFile(path) //nolint:gosec // a file the agent named, read as the user it runs as
	}
	if err != nil {
		return sessionsdomain.ErrVisual.WithDetail("%s: %v", path, err)
	}
	return d.showVisual(ctx, spec)
}

func (d Delegation) showVisual(ctx context.Context, spec []byte) error {
	self, err := d.self("")
	if err != nil {
		return err
	}
	if !json.Valid(spec) {
		return sessionsdomain.ErrVisual.WithDetail("the spec is not JSON")
	}
	var shown localapi.Visual
	if err := d.call(ctx, http.MethodPost, "/v1/sessions/"+self+"/visuals",
		localapi.VisualRequest{Visual: spec}, &shown); err != nil {
		return err
	}
	_, err = fmt.Fprintf(d.Out, "shown in the chat: %q, %d blocks; do not repeat its numbers, say what they mean\n",
		shown.Title, shown.Blocks)
	return err
}
