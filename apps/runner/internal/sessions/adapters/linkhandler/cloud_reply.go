package linkhandler

import (
	"context"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// cloudReplyBudget is how long a `cloud.reply` has from the moment it
// arrives, its wait behind an earlier reply to the same session included.
// The control plane waits 60 s for the answer, so this one always comes
// before it gives up and has to count the message as maybe sent.
const cloudReplyBudget = 45 * time.Second

// CloudReply answers `cloud.reply`: a reply typed in the console's chat of a
// cloud session the Stop hook did not take, sent with the host's own claude.ai
// sign-in.
// One that waited its whole budget behind another is refused unsent, which
// hands it back to the session's Stop hook.
func (h *Handler) CloudReply(ctx context.Context, m link.CloudReply, received time.Time) {
	deadline := received.Add(cloudReplyBudget)
	if !time.Now().Before(deadline) {
		h.port.Fail(m.CommandID, domain.ErrCloudReply.WithDetail(
			"waited %s behind an earlier message to the session; not sent", cloudReplyBudget))
		return
	}
	ctx, cancel := context.WithDeadline(ctx, deadline)
	defer cancel()
	if err := h.opts.Replier.Send(ctx, m.CloudSessionID, m.Text); err != nil {
		h.port.Fail(m.CommandID, err)
		return
	}
	_ = h.port.Send(link.CloudReplied{Type: link.TypeCloudReplied, CommandID: m.CommandID})
}
