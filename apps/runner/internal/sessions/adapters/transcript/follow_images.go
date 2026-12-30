package transcript

import (
	"bufio"
	"crypto/sha256"
	"encoding/json"
	"io"
	"os"
	"slices"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
)

// A conversation's images sent when asked for: an entry names each
// (chat.ImageRef), and the console asks for the preview of the ones it
// draws. A chat full of screenshots otherwise had every one of them decoded,
// scaled and sent on each attach and each older page.
const (
	// imageEvery is the least time between two images of one attachment. Each
	// goes out ahead of every PTY frame on the link, so a guest asking in a
	// loop would otherwise hold up the owner's terminals. Making a preview
	// takes about as long.
	imageEvery = 50 * time.Millisecond
	// previewsKept bounds previewCache: at most 128KB each, so about 8MB.
	previewsKept = 64
)

// nextImage is where the next ask for an image comes from: nowhere while an
// answer is still to leave, so asks wait in their channel.
func (f *follower) nextImage(asks <-chan app.ChatImageRef) <-chan app.ChatImageRef {
	if f.image != nil {
		return nil
	}
	return asks
}

// askImage makes the preview of the image at ref the answer to send. An
// image that is not there (the transcript was replaced, or the subagent is
// not one of this conversation's) is answered with none.
func (f *follower) askImage(ref app.ChatImageRef) {
	f.image = &app.ChatImage{Ref: ref}
	if f.images == nil {
		return
	}
	line, ok := lineOf(f.imageFile(ref.AgentID), ref.At)
	if !ok {
		return
	}
	sources := f.images.LineImages(line)
	if ref.Index < 0 || ref.Index >= len(sources) {
		return
	}
	f.image.Data = f.previews.preview(sources[ref.Index], f.imageMax)
}

// imageFile is the transcript an image is in: the conversation's own, or the
// one of its subagent agentID; "" for a subagent it does not have.
func (f *follower) imageFile(agentID string) string {
	if agentID == "" {
		return f.path
	}
	if f.subs == nil {
		return ""
	}
	for _, subagent := range f.subs.source.Subagents(f.path) {
		if subagent.Meta.ID == agentID {
			return subagent.Path
		}
	}
	return ""
}

// flushImage sends the answer waiting to leave; one the link refuses is
// offered again on the next check.
func (f *follower) flushImage() {
	if f.image == nil || time.Since(f.imageSent) < imageEvery {
		return
	}
	if f.sendImage(*f.image) == nil {
		f.image, f.imageSent = nil, time.Now()
	}
}

// imageDue wakes the follower once an answer held back by imageEvery may
// leave; one the link refused waits for the next check instead.
func (f *follower) imageDue() <-chan time.Time {
	if wait := imageEvery - time.Since(f.imageSent); f.image != nil && wait > 0 {
		return time.After(wait)
	}
	return nil
}

// lineOf is the line of the file at path that starts at at, false when none
// does.
func lineOf(path string, at int64) ([]byte, bool) {
	if path == "" || at < 0 || at > 0 && !lineStartsAt(path, at) {
		return nil, false
	}
	file, err := os.Open(path) //nolint:gosec // the followed conversation's own file, or one of its subagents'
	if err != nil {
		return nil, false
	}
	defer func() { _ = file.Close() }()
	line, whole, err := nextLine(bufio.NewReaderSize(io.NewSectionReader(file, at, pageWindowMax), 64<<10), pageWindowMax)
	return line.text, err == nil && whole && !line.long
}

// previewCache keeps the previews last made, by the image they are of: the
// same screenshot is asked for again on a reload, by a second reader, and
// when a step is opened again.
type previewCache struct {
	mu   sync.Mutex
	kept []keptPreview
}

type keptPreview struct {
	image [sha256.Size]byte
	max   int
	data  string
}

// preview is the preview of source as base64 of at most max bytes, "" for an
// image none can be made of.
func (c *previewCache) preview(source json.RawMessage, max int) string {
	key := sha256.Sum256(source)
	c.mu.Lock()
	at := slices.IndexFunc(c.kept, func(k keptPreview) bool { return k.image == key && k.max == max })
	if at >= 0 {
		found := c.kept[at]
		c.kept = append(slices.Delete(c.kept, at, at+1), found)
		c.mu.Unlock()
		return found.data
	}
	c.mu.Unlock()
	made := chat.PreviewImage(source, max)
	if made == nil {
		return ""
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.kept) >= previewsKept {
		c.kept = slices.Delete(c.kept, 0, 1)
	}
	c.kept = append(c.kept, keptPreview{image: key, max: max, data: made.Data})
	return made.Data
}
