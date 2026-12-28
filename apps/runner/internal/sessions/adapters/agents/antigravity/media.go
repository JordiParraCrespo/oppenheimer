package antigravity

import (
	"encoding/json"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/transcript/chat"
)

func uriPath(raw string) string {
	if strings.HasPrefix(raw, "file://") {
		parsed, err := url.Parse(raw)
		if err != nil || parsed.Path == "" {
			return ""
		}
		return filepath.FromSlash(parsed.Path)
	}
	return raw
}

// imagesOf collects image media entries, resolving each path and keeping
// only those that live inside home (after symlink resolution); an image outside
// home keeps an empty slot so it still renders as a placeholder without reading
// outside Antigravity's data directory.
func imagesOf(home string, media []attachment) []string {
	var paths []string
	var resolvedHome string
	if home != "" {
		if r, err := filepath.EvalSymlinks(home); err == nil {
			resolvedHome = r
		}
	}
	for _, m := range media {
		if m.MimeType != "" && !strings.HasPrefix(m.MimeType, "image/") {
			continue
		}
		var safePath string
		if resolvedHome != "" && m.URI != "" {
			if p := uriPath(m.URI); p != "" {
				if resolved, err := filepath.EvalSymlinks(p); err == nil {
					if rel, err := filepath.Rel(resolvedHome, resolved); err == nil &&
						rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
						safePath = resolved
					}
				}
			}
		}
		paths = append(paths, safePath)
	}
	return paths
}

// encodeWithMedia marshals entry and fills in scaled JPEG previews for any
// readable image paths that fit under max. An entry already over max before
// previews is still returned so ReadPage counts it in Dropped and Follow drops it.
func encodeWithMedia(entry chat.Entry, blocks []chat.Block, imagePaths []string, max int) [][]byte {
	bare, err := json.Marshal(entry)
	if err != nil {
		return nil
	}
	if len(imagePaths) == 0 || max <= 0 || len(bare) > max {
		return [][]byte{bare}
	}
	share := (max - len(bare) - len(imagePaths)*chat.PreviewOverhead) / len(imagePaths)
	if share < chat.PreviewMinBytes {
		return [][]byte{bare}
	}
	var slots []**chat.ImageSource
	for i := range blocks {
		if blocks[i].Type == "image" || blocks[i].Type == "tool_result" {
			slots = append(slots, blocks[i].Slots()...)
		}
	}
	loaded := false
	for i, slot := range slots {
		if i >= len(imagePaths) || imagePaths[i] == "" {
			continue
		}
		if data, ok := readBoundedFile(imagePaths[i], imageMax); ok {
			if preview := chat.PreviewBytes(data, share); preview != nil {
				*slot = preview
				loaded = true
			}
		}
	}
	if !loaded {
		return [][]byte{bare}
	}
	encoded, err := json.Marshal(entry)
	if err != nil || len(encoded) > max {
		return [][]byte{bare}
	}
	return [][]byte{encoded}
}

func readBoundedFile(path string, limit int64) ([]byte, bool) {
	file, err := os.Open(path) //nolint:gosec // path is validated under Antigravity's own home directory
	if err != nil {
		return nil, false
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() > limit {
		return nil, false
	}
	data, err := io.ReadAll(io.LimitReader(file, limit+1))
	if err != nil || int64(len(data)) > limit {
		return nil, false
	}
	return data, true
}
