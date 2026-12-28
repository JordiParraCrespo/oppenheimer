package cli

import (
	"context"
	"fmt"
	"net/http"
	"path/filepath"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/localapi"

	sessionsdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// WatchPull asks to be woken by a pull request's events, or to stop.
func (d Delegation) WatchPull(ctx context.Context, repo string, number int, watch bool) error {
	self, err := d.self("")
	if err != nil {
		return err
	}
	var out sessionsdomain.PullWatch
	if err := d.call(ctx, http.MethodPost, "/v1/sessions/"+self+"/pulls",
		localapi.WatchPullRequest{Repo: repo, Number: number, Watch: watch}, &out); err != nil {
		return err
	}
	line := fmt.Sprintf("watching pull request #%d: you will be told when its checks finish, someone reviews or comments, or it merges", number)
	if !watch {
		line = fmt.Sprintf("no longer watching pull request #%d", number)
	}
	_, err = fmt.Fprintln(d.Out, line)
	return err
}

// Notify tells the person a line in the console's Inbox.
func (d Delegation) Notify(ctx context.Context, text string) error {
	self, err := d.self("")
	if err != nil {
		return err
	}
	var notice sessionsdomain.Notice
	if err := d.call(ctx, http.MethodPost, "/v1/sessions/"+self+"/notify", localapi.TextRequest{Text: text}, &notice); err != nil {
		return err
	}
	_, err = fmt.Fprintln(d.Out, "sent to the person's Inbox")
	return err
}

// SendFile shows the person a file in this session's chat.
func (d Delegation) SendFile(ctx context.Context, path, caption string) error {
	self, err := d.self("")
	if err != nil {
		return err
	}
	absolute, err := filepath.Abs(path)
	if err != nil {
		return sessionsdomain.ErrShare.WithDetail("%s: %v", path, err)
	}
	var shared localapi.SharedFile
	if err := d.call(ctx, http.MethodPost, "/v1/sessions/"+self+"/files",
		localapi.ShareRequest{Path: absolute, Caption: caption}, &shared); err != nil {
		return err
	}
	shown := "in the chat"
	if !shared.Preview {
		shown = "in the chat, by name (too large or not an image or text to show)"
	}
	_, err = fmt.Fprintf(d.Out, "shared %s (%s, %d bytes) %s\n", shared.Name, shared.MediaType, shared.Size, shown)
	return err
}
