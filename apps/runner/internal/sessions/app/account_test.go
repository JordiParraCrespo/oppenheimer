package app_test

import (
	"context"
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

func openAs(t *testing.T, view *app.AccountSessions, id string) domain.Session {
	t.Helper()
	session, err := view.Create(context.Background(), app.CreateInput{
		ID: id, Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
		// What the link would pass for another account is ignored.
		Owner: "acct_someone_else",
	})
	if err != nil {
		t.Fatalf("create as %s: %v", view.Account(), err)
	}
	return session
}

// failOnForeign is the assertion a test relies on: a view handed another
// account's session fails the test, as it is logged as an error in
// production.
func failOnForeign(t *testing.T) func(domain.Session) {
	return func(s domain.Session) { t.Errorf("view admitted a session of %q: %s", s.Owner, s.ID) }
}

// One machine, two accounts: each view lists, finds and acts on its own
// sessions only. Breaking this puts B's sessions in A's hello, or lets A's
// console stop B's agent.
func TestAnAccountsViewYieldsNoneOfAnotherAccountsSessions(t *testing.T) {
	h := newFakeHarness(t)
	a := h.svc.ForAccount("acct_a", failOnForeign(t))
	b := h.svc.ForAccount("acct_b", failOnForeign(t))
	mine := openAs(t, a, "11111111-1111-4111-8111-111111111111")
	theirs := openAs(t, b, "22222222-2222-4222-8222-222222222222")

	if mine.Owner != "acct_a" || theirs.Owner != "acct_b" {
		t.Fatalf("owners = %q, %q; a session records the account that made it", mine.Owner, theirs.Owner)
	}
	ids := func(v *app.AccountSessions) []string {
		var out []string
		for _, s := range v.List() {
			out = append(out, s.ID)
		}
		return out
	}
	if got := ids(a); !slices.Equal(got, []string{mine.ID}) {
		t.Fatalf("A lists %v", got)
	}
	if got := ids(b); !slices.Equal(got, []string{theirs.ID}) {
		t.Fatalf("B lists %v", got)
	}
	if _, err := a.Get(theirs.ID); err == nil {
		t.Fatal("A found B's session")
	}
	if !a.HeldElsewhere(theirs.ID) || a.HeldElsewhere(mine.ID) || a.HeldElsewhere("nobody") {
		t.Fatal("HeldElsewhere does not tell another account's session from one's own or an unknown id")
	}
	if _, err := a.Stop(context.Background(), theirs.ID); err == nil {
		t.Fatal("A stopped B's session")
	}
	if err := a.Send(context.Background(), theirs.ID, 0, "rm -rf ."); err == nil {
		t.Fatal("A typed into B's session")
	}
	if got, _ := b.Get(theirs.ID); got.State == domain.StateStopped {
		t.Fatal("B's session was stopped through A")
	}
}

// The assertion: a session of another account reaching the view is refused
// and heard, never passed on.
func TestAViewRefusesAndReportsAForeignSession(t *testing.T) {
	h := newFakeHarness(t)
	var heard []string
	a := h.svc.ForAccount("acct_a", func(s domain.Session) { heard = append(heard, s.ID) })
	theirs := openAs(t, h.svc.ForAccount("acct_b", nil), "22222222-2222-4222-8222-222222222222")

	if err := a.Admit(theirs); err == nil {
		t.Fatal("Admit let another account's session through")
	}
	if !slices.Equal(heard, []string{theirs.ID}) {
		t.Fatalf("foreign hook heard %v", heard)
	}
}

// A create for an id another account holds finds nothing rather than handing
// that session over.
func TestACreateCannotTakeOverAnotherAccountsSession(t *testing.T) {
	h := newFakeHarness(t)
	theirs := openAs(t, h.svc.ForAccount("acct_b", nil), "22222222-2222-4222-8222-222222222222")
	_, err := h.svc.ForAccount("acct_a", nil).Create(context.Background(), app.CreateInput{
		ID: theirs.ID, Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
	})
	if err == nil {
		t.Fatal("a create for B's session id answered it to A")
	}
}

// Removing one account's host ends that account's sessions only.
func TestEndAllThroughAViewEndsOnlyThatAccountsSessions(t *testing.T) {
	h := newFakeHarness(t)
	a := h.svc.ForAccount("acct_a", nil)
	b := h.svc.ForAccount("acct_b", nil)
	mine := openAs(t, a, "11111111-1111-4111-8111-111111111111")
	theirs := openAs(t, b, "22222222-2222-4222-8222-222222222222")

	if _, err := a.EndAll(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got, _ := a.Get(mine.ID); got.State != domain.StateStopped {
		t.Fatalf("A's session is %s, want stopped", got.State)
	}
	if got, _ := b.Get(theirs.ID); got.State == domain.StateStopped {
		t.Fatal("ending A's sessions stopped B's")
	}
}

// Sessions an older runner made carry no owner until claimed; unclaimed,
// they are in no account's view.
func TestClaimGivesUnownedSessionsAnOwner(t *testing.T) {
	h := newFakeHarness(t)
	legacy := h.open(t)
	a := h.svc.ForAccount("acct_a", nil)
	if len(a.List()) != 0 {
		t.Fatal("an unowned session is in an account's view before it is claimed")
	}
	claimed := h.svc.Claim(func(domain.Session) string { return "acct_a" })
	if !slices.Equal(claimed, []string{legacy.ID}) || len(a.List()) != 1 {
		t.Fatalf("claimed %v, A lists %d", claimed, len(a.List()))
	}
	if again := h.svc.Claim(func(domain.Session) string { return "acct_b" }); len(again) != 0 {
		t.Fatalf("a claimed session was claimed again: %v", again)
	}
}

// A child is its parent's account's: it reports on the parent's link.
func TestAChildTakesItsParentsAccount(t *testing.T) {
	h := newFakeHarness(t)
	parent, err := h.svc.ForAccount("acct_b", nil).Create(context.Background(), app.CreateInput{
		ID: "22222222-2222-4222-8222-222222222222", Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude, GitAuthor: domain.GitAuthor{Name: "B Person", Email: "b@example.com"},
	})
	if err != nil {
		t.Fatal(err)
	}
	children := app.NewChildren(app.ChildrenOptions{Sessions: h.svc, Terminals: h.terminals})
	child, err := children.Delegate(context.Background(), app.DelegateInput{Parent: parent.ID, Task: "look", Agent: domain.AgentClaude, Repo: "jordi/oppenheimer"})
	if err != nil {
		t.Fatal(err)
	}
	if child.Owner != "acct_b" {
		t.Fatalf("child owner = %q, want its parent's", child.Owner)
	}
	if child.GitAuthor != parent.GitAuthor {
		t.Fatalf("child signs as %+v, want its parent's %+v", child.GitAuthor, parent.GitAuthor)
	}
}

// A child the control plane sends on one account's link is made only under
// that account's parent. Breaking this lets A's control plane hang a child
// on B's session, whose finish then wakes B's agent.
func TestAChildCannotBeMadeUnderAnotherAccountsSession(t *testing.T) {
	h := newFakeHarness(t)
	theirs := openAs(t, h.svc.ForAccount("acct_b", nil), "22222222-2222-4222-8222-222222222222")
	_, err := h.svc.ForAccount("acct_a", nil).Create(context.Background(), app.CreateInput{
		ID: "33333333-3333-4333-8333-333333333333", Parent: theirs.ID,
		Repo: "jordi/oppenheimer", Remote: "https://github.test/jordi/oppenheimer.git",
		BaseBranch: "main", Agent: domain.AgentClaude,
	})
	if err == nil {
		t.Fatal("A's link made a child under B's session")
	}
	if _, err := h.svc.Get("33333333-3333-4333-8333-333333333333"); err == nil {
		t.Fatal("the refused child was made all the same")
	}
}
