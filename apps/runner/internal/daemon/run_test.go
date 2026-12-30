package daemon

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/devices"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/layout"
)

// A second `runner run` is refused before it looks for devices: the first one
// holds the pool that knows which session has which.
func TestASecondRunIsRefusedBeforeItLooksForDevices(t *testing.T) {
	paths := layout.Paths{Home: t.TempDir()}
	if err := os.MkdirAll(filepath.Dir(paths.Lock()), 0o700); err != nil {
		t.Fatal(err)
	}
	release, err := layout.Lock(paths.Lock())
	if err != nil {
		t.Fatal(err)
	}
	defer release()

	looked := false
	second := &Daemon{Deps: Deps{Paths: paths, FindDevices: func() (devices.Module, error) {
		looked = true
		return devices.Module{}, nil
	}}}
	err = second.Run(t.Context(), slog.New(slog.NewTextHandler(io.Discard, nil)), RunOptions{ShutdownTimeout: time.Second})
	if err == nil {
		t.Fatal("a second run started while the first held the lock")
	}
	if looked {
		t.Fatal("the second run looked for devices before the lock refused it")
	}
}
