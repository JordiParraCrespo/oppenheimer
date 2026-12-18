package cli

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
)

// cloudLedgerFile is where a host remembers the cloud sessions it started,
// in the runner's state directory.
const cloudLedgerFile = "cloud-starts.json"

// cloudLedgerCap bounds the file: a create sent again comes within minutes,
// so only the newest starts need remembering.
const cloudLedgerCap = 500

// cloudLedgerMu serialises the read-modify-write of the file across the
// handler's lanes.
var cloudLedgerMu sync.Mutex

// cloudStart is one remembered start: the cloud session `claude --cloud` or
// the Codex cloud thread made for an Oppenheimer session, and when.
type cloudStart struct {
	ID    string    `json:"id"`
	URL   string    `json:"url"`
	Title string    `json:"title,omitempty"`
	At    time.Time `json:"at"`
	// Agent is the catalog id that started it; empty is Claude Code, from
	// before another agent could be started.
	Agent string `json:"agent,omitempty"`
	// Status is the vendor's own word for where it stands, as last reported
	// to the control plane, for an agent whose CLI the host follows it with;
	// empty until the first report, and always for one it does not follow
	// (Claude Code's, which the browser extension follows).
	Status string `json:"status,omitempty"`
	// Account is the account whose link started it, and the only one whose
	// link reports on it. Empty for a start an older runner recorded, until
	// claim names its account.
	Account string `json:"account,omitempty"`
}

// cloudWatch is a start whose status is still owed to the control plane, by
// the Oppenheimer session it was made for.
type cloudWatch struct {
	SessionID string
	ID        string
	Status    string
}

// cloudLedger is the cloud sessions this host started, by Oppenheimer session
// id, on disk. A start whose `session.started` never reached the control plane
// (the link was down, then the runner restarted) is sent its create again by
// the next hello; the ledger is what lets that create report the session the
// first one made instead of starting a second.
type cloudLedger struct {
	path string
}

func newCloudLedger(stateDir string) cloudLedger {
	return cloudLedger{path: filepath.Join(stateDir, cloudLedgerFile)}
}

// find answers the cloud session account started for sessionID, if one
// was; another account's start is not found.
func (l cloudLedger) find(sessionID, account string) (cloud.Started, bool) {
	cloudLedgerMu.Lock()
	defer cloudLedgerMu.Unlock()
	entries, _ := l.read()
	entry, ok := entries[sessionID]
	if !ok || entry.Account != account {
		return cloud.Started{}, false
	}
	return cloud.Started{ID: entry.ID, URL: entry.URL, Title: entry.Title}, true
}

// owner is the account whose link started sessionID's cloud session, when
// the ledger has it.
func (l cloudLedger) owner(sessionID string) (string, bool) {
	cloudLedgerMu.Lock()
	defer cloudLedgerMu.Unlock()
	entries, _ := l.read()
	entry, ok := entries[sessionID]
	return entry.Account, ok
}

// claim gives account every start an older runner recorded with none.
func (l cloudLedger) claim(account string) error {
	cloudLedgerMu.Lock()
	defer cloudLedgerMu.Unlock()
	entries, err := l.read()
	if err != nil || len(entries) == 0 {
		return nil //nolint:nilerr // no ledger is nothing to claim
	}
	changed := false
	for id, entry := range entries {
		if entry.Account == "" {
			entry.Account = account
			entries[id] = entry
			changed = true
		}
	}
	if !changed {
		return nil
	}
	return l.write(entries)
}

// record remembers the cloud session agent started for sessionID on
// account's link, keeping the newest cloudLedgerCap.
func (l cloudLedger) record(sessionID, account, agent string, started cloud.Started, at time.Time) error {
	cloudLedgerMu.Lock()
	defer cloudLedgerMu.Unlock()
	entries, err := l.read()
	if err != nil {
		entries = map[string]cloudStart{}
	}
	entry := cloudStart{ID: started.ID, URL: started.URL, Title: started.Title, At: at, Account: account}
	if agent != claudeCloudAgent {
		entry.Agent = agent
	}
	entries[sessionID] = entry
	return l.write(entries)
}

// unsettled is account's starts of agent since `since` whose last reported
// status could still change, by its own vendor's `settled`: the ones its
// link's status poll asks about.
func (l cloudLedger) unsettled(account, agent string, settled func(string) bool, since time.Time) []cloudWatch {
	cloudLedgerMu.Lock()
	defer cloudLedgerMu.Unlock()
	entries, _ := l.read()
	var out []cloudWatch
	for sessionID, entry := range entries {
		if entry.Account != account || entry.Agent != agent || settled(entry.Status) || entry.At.Before(since) {
			continue
		}
		out = append(out, cloudWatch{SessionID: sessionID, ID: entry.ID, Status: entry.Status})
	}
	sort.Slice(out, func(a, b int) bool { return out[a].SessionID < out[b].SessionID })
	return out
}

// reported remembers that status was reported for sessionID's task, so the
// next poll reports only a change.
func (l cloudLedger) reported(sessionID, status string) error {
	cloudLedgerMu.Lock()
	defer cloudLedgerMu.Unlock()
	entries, err := l.read()
	if err != nil {
		return err
	}
	entry, ok := entries[sessionID]
	if !ok {
		return nil
	}
	entry.Status = status
	entries[sessionID] = entry
	return l.write(entries)
}

// write keeps the newest cloudLedgerCap of entries and replaces the file with
// them. The caller holds cloudLedgerMu.
func (l cloudLedger) write(entries map[string]cloudStart) error {
	if len(entries) > cloudLedgerCap {
		ids := make([]string, 0, len(entries))
		for id := range entries {
			ids = append(ids, id)
		}
		sort.Slice(ids, func(a, b int) bool { return entries[ids[a]].At.After(entries[ids[b]].At) })
		for _, id := range ids[cloudLedgerCap:] {
			delete(entries, id)
		}
	}
	raw, err := json.Marshal(entries)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(l.path), 0o700); err != nil {
		return err
	}
	// Written beside and renamed over, so a crash leaves the old file or the new one.
	tmp := l.path + ".tmp"
	if err := os.WriteFile(tmp, raw, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, l.path)
}

func (l cloudLedger) read() (map[string]cloudStart, error) {
	entries := map[string]cloudStart{}
	raw, err := os.ReadFile(l.path)
	if errors.Is(err, fs.ErrNotExist) {
		return entries, nil
	}
	if err != nil {
		return entries, err
	}
	if err := json.Unmarshal(raw, &entries); err != nil {
		return map[string]cloudStart{}, err
	}
	return entries, nil
}
