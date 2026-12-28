package daemon

import (
	"fmt"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/cloud"
)

func TestCloudLedgerRemembersAStartAcrossProcesses(t *testing.T) {
	dir := t.TempDir()
	started := cloud.Started{ID: "session_01abcdefgh", URL: "https://claude.ai/code/session_01abcdefgh", Title: "Fix it"}
	if err := newCloudLedger(dir).record("s-1", "acct_a", claudeCloudAgent, started, time.Now()); err != nil {
		t.Fatalf("record: %v", err)
	}

	// A new ledger over the same directory: the runner after a restart.
	got, ok := newCloudLedger(dir).find("s-1", "acct_a")
	if !ok || got != started {
		t.Fatalf("find = %+v, %v; want %+v", got, ok, started)
	}
	if _, ok := newCloudLedger(dir).find("s-2", "acct_a"); ok {
		t.Fatal("found a start that was never recorded")
	}
}

func TestCloudLedgerKeepsTheNewest(t *testing.T) {
	ledger := newCloudLedger(t.TempDir())
	base := time.Now()
	for i := range cloudLedgerCap + 5 {
		id := fmt.Sprintf("s-%d", i)
		if err := ledger.record(id, "", claudeCloudAgent, cloud.Started{ID: "session_0" + id}, base.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatalf("record %s: %v", id, err)
		}
	}
	if _, ok := ledger.find("s-0", ""); ok {
		t.Fatal("kept the oldest start past the cap")
	}
	if _, ok := ledger.find(fmt.Sprintf("s-%d", cloudLedgerCap+4), ""); !ok {
		t.Fatal("dropped the newest start")
	}
}

// A start is its account's: another account's link neither finds it (and
// so would start its own) nor polls its status.
func TestCloudLedgerKeepsEachAccountsStartsApart(t *testing.T) {
	dir := t.TempDir()
	if err := newCloudLedger(dir).record("s-1", "acct_a", codexCloudAgent, cloud.Started{ID: "task_1"}, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, ok := newCloudLedger(dir).find("s-1", "acct_b"); ok {
		t.Fatal("B found A's cloud start")
	}
	if got := newCloudLedger(dir).unsettled("acct_b", codexCloudAgent, func(string) bool { return false }, time.Time{}); len(got) != 0 {
		t.Fatalf("B polls A's cloud starts: %v", got)
	}
	if got := newCloudLedger(dir).unsettled("acct_a", codexCloudAgent, func(string) bool { return false }, time.Time{}); len(got) != 1 {
		t.Fatalf("A polls %v", got)
	}
}
