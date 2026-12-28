package domain_test

import (
	"slices"
	"testing"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// The git of a command typed in a shell has that shell's ssh settings and none
// of the service's: one the shell has unset is gone, not kept and not blank.
// Work nobody asked for from a shell keeps the service's.
func TestGitEnvironTakesTheShellsSSHInPlaceOfTheServices(t *testing.T) {
	service := []string{"PATH=/bin", "GIT_SSH_COMMAND=service-ssh", "SSH_AUTH_SOCK=/service"}
	if got := domain.GitEnviron(t.Context(), service); !slices.Equal(got, service) {
		t.Errorf("with no shell: %q, want the service's own", got)
	}
	shell := map[string]string{"SSH_AUTH_SOCK": "/shell", "PATH": "/elsewhere"}
	want := []string{"PATH=/bin", "SSH_AUTH_SOCK=/shell"}
	if got := domain.GitEnviron(domain.WithShell(t.Context(), shell), service); !slices.Equal(got, want) {
		t.Errorf("for a shell: %q, want %q", got, want)
	}
	if service[1] != "GIT_SSH_COMMAND=service-ssh" {
		t.Error("the service's own environment was changed")
	}
}
