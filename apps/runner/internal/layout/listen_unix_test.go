package layout

import (
	"errors"
	"os"
	"strings"
	"syscall"
	"testing"

	hostdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// ownedBy is a directory's FileInfo as another account would see its own.
type ownedBy struct {
	os.FileInfo
	uid uint32
}

func (o ownedBy) Sys() any { return &syscall.Stat_t{Uid: o.uid} }

func TestPrivateDirectoryRefusesADirectoryAnotherAccountOwns(t *testing.T) {
	dir := t.TempDir()
	stranger := func(path string) (os.FileInfo, error) {
		info, err := os.Lstat(path)
		if err != nil {
			return nil, err
		}
		return ownedBy{FileInfo: info, uid: uint32(os.Getuid()) + 1}, nil
	}

	err := privateDirectoryWith(dir, stranger, os.Getuid())

	var refused *problem.Error
	if !errors.As(err, &refused) || refused.Code != hostdomain.ErrRunnerDirectory.Code {
		t.Fatalf("want ErrRunnerDirectory, got %v", err)
	}
	if !strings.Contains(err.Error(), "not owned by this account") {
		t.Fatalf("the refusal should say why: %v", err)
	}
}
