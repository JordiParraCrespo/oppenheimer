package transcript_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const conversation = "3f1c2b8e-4a5d-4c6e-9f70-1a2b3c4d5e6f"

// Lines as Claude Code writes them, trimmed to the fields the reader looks at
// plus a few it must ignore.
const (
	snapshotLine = `{"type":"file-history-snapshot","messageId":"m-0","snapshot":{}}`
	promptLine   = `{"parentUuid":null,"isSidechain":false,"userType":"external","cwd":"/w/sessions/bold-otter-3f9a7k/oppenheimer","sessionId":"` + conversation + `","type":"user","message":{"role":"user","content":"Fix the repo picker so it lists archived repos"},"uuid":"u-1"}`
	answerLine   = `{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Looking."}]}}`
)

// write puts a transcript where Claude Code keeps it: a folder named after the
// working directory, a file named after the conversation.
func write(t *testing.T, lines ...string) string {
	t.Helper()
	projects := t.TempDir()
	dir := filepath.Join(projects, "-w-sessions-bold-otter-3f9a7k-oppenheimer")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	body := strings.Join(lines, "\n")
	if len(lines) > 0 {
		body += "\n"
	}
	if err := os.WriteFile(filepath.Join(dir, conversation+".jsonl"), []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return projects
}
