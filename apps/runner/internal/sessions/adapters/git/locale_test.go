package git_test

import (
	"bytes"
	"context"
	"encoding/binary"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"testing"
)

// speakSpanish puts the process in Spanish, with a translation of git made
// here that holds the messages the adapter reads. The locale is the host's
// own, or made here when it has none and can (glibc's localedef). It skips
// where git still answers in English (Apple's, a build without translations),
// since there is nothing to misread there. Run on git 2.43.
func speakSpanish(t *testing.T) {
	t.Helper()
	dir := t.TempDir()
	messages := filepath.Join(dir, "es", "LC_MESSAGES")
	if err := os.MkdirAll(messages, 0o700); err != nil {
		t.Fatal(err)
	}
	catalog := moFile(map[string]string{
		"":                            "Content-Type: text/plain; charset=UTF-8\n",
		"couldn't find remote ref %s": "no se pudo encontrar la referencia remota %s",
	})
	if err := os.WriteFile(filepath.Join(messages, "git.mo"), catalog, 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("GIT_TEXTDOMAINDIR", dir)
	t.Setenv("LC_ALL", "es_ES.UTF-8")
	t.Setenv("LANGUAGE", "es")
	if exec.Command("localedef", "-i", "es_ES", "-f", "UTF-8", filepath.Join(dir, "es_ES.UTF-8")).Run() == nil {
		t.Setenv("LOCPATH", dir)
	}

	empty := filepath.Join(dir, "empty.git")
	git(t, "", "init", "--bare", "-q", empty)
	out, _ := exec.Command("git", "-C", empty, "fetch", empty, "refs/heads/none").CombinedOutput()
	if !strings.Contains(string(out), "no se pudo encontrar") {
		t.Skipf("this git does not translate its messages: %s", out)
	}
}

// moFile is a gettext catalog: the header, the two sorted tables of string
// lengths and offsets, then the strings.
func moFile(messages map[string]string) []byte {
	keys := make([]string, 0, len(messages))
	for key := range messages {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	const header = 28
	count := uint32(len(keys))
	var tables, text bytes.Buffer
	at := uint32(header) + 16*count
	add := func(s string) {
		_ = binary.Write(&tables, binary.LittleEndian, []uint32{uint32(len(s)), at + uint32(text.Len())})
		text.WriteString(s + "\x00")
	}
	for _, key := range keys {
		add(key)
	}
	for _, key := range keys {
		add(messages[key])
	}
	var out bytes.Buffer
	_ = binary.Write(&out, binary.LittleEndian, []uint32{0x950412de, 0, count, header, header + 8*count, 0, 0})
	out.Write(tables.Bytes())
	out.Write(text.Bytes())
	return out.Bytes()
}

// A session on an empty repository gets its first commit whatever language
// the host speaks. The regression this guards: git's words read in English
// while git answered in the person's language, so an empty repository was
// taken for a mistyped base and the create failed.
func TestAnEmptyRepositoryIsRecognisedOnAHostInAnotherLanguage(t *testing.T) {
	speakSpanish(t)
	bare := filepath.Join(t.TempDir(), "empty.git")
	git(t, "", "init", "--bare", "-q", "-b", "main", bare)
	c, _ := client(t)

	if err := c.Ensure(context.Background(), repo, bare, "main"); err != nil {
		t.Fatalf("ensure: %v", err)
	}
	if out := git(t, bare, "rev-list", "--count", "main"); strings.TrimSpace(out) != "1" {
		t.Fatalf("commits on main = %q, want the first one", out)
	}
}
