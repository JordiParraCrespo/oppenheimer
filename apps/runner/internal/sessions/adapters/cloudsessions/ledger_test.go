package cloudsessions

import (
	"fmt"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func TestCloudLedgerRemembersAStartAcrossProcesses(t *testing.T) {
	dir := t.TempDir()
	started := domain.CloudStarted{ID: "session_01abcdefgh", URL: "https://claude.ai/code/session_01abcdefgh", Title: "Fix it"}
	if err := NewLedger(dir).Record("s-1", "acct_a", claudeCloudAgent, started, time.Now()); err != nil {
		t.Fatalf("record: %v", err)
	}

	// A new ledger over the same directory: the runner after a restart.
	got, ok := NewLedger(dir).find("s-1", "acct_a")
	if !ok || got != started {
		t.Fatalf("find = %+v, %v; want %+v", got, ok, started)
	}
	if _, ok := NewLedger(dir).find("s-2", "acct_a"); ok {
		t.Fatal("found a start that was never recorded")
	}
}

func TestCloudLedgerKeepsTheNewest(t *testing.T) {
	ledger := NewLedger(t.TempDir())
	base := time.Now()
	for i := range ledgerCap + 5 {
		id := fmt.Sprintf("s-%d", i)
		if err := ledger.Record(id, "", claudeCloudAgent, domain.CloudStarted{ID: "session_0" + id}, base.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatalf("record %s: %v", id, err)
		}
	}
	if _, ok := ledger.find("s-0", ""); ok {
		t.Fatal("kept the oldest start past the cap")
	}
	if _, ok := ledger.find(fmt.Sprintf("s-%d", ledgerCap+4), ""); !ok {
		t.Fatal("dropped the newest start")
	}
}

// A start is its account's: another account's link neither finds it (and
// so would start its own) nor polls its status.
func TestCloudLedgerKeepsEachAccountsStartsApart(t *testing.T) {
	dir := t.TempDir()
	if err := NewLedger(dir).Record("s-1", "acct_a", codexCloudAgent, domain.CloudStarted{ID: "task_1"}, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, ok := NewLedger(dir).find("s-1", "acct_b"); ok {
		t.Fatal("B found A's cloud start")
	}
	if got := NewLedger(dir).unsettled("acct_b", codexCloudAgent, func(string) bool { return false }, time.Time{}); len(got) != 0 {
		t.Fatalf("B polls A's cloud starts: %v", got)
	}
	if got := NewLedger(dir).unsettled("acct_a", codexCloudAgent, func(string) bool { return false }, time.Time{}); len(got) != 1 {
		t.Fatalf("A polls %v", got)
	}
}
