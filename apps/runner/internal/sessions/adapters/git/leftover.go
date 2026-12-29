package git

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/execx"
)

// A runner that is killed leaves the checkouts it had started writing. When
// one of those ends it takes the index's lock with it by path, which by then
// may be the lock of the checkout made in its place. So whoever makes or
// removes the worktree ends it first.

// checkoutMark is a git setting that means nothing to git: on a checkout's
// command line it says which worktree it writes. The path is hashed because ps
// shows a letter it cannot print as something else.
func checkoutMark(path string) string {
	sum := sha256.Sum256([]byte(filepath.Clean(path)))
	return "oppenheimer.checkout=" + hex.EncodeToString(sum[:12])
}

// endLeftover ends the checkouts of the worktree at path that a runner killed
// since had started, with the helpers they run. A process table that cannot be
// read ends none.
func (c *Client) endLeftover(ctx context.Context, path string) {
	res, err := execx.Run(ctx, execx.Spec{
		Name: "ps", Args: []string{"-A", "-ww", "-o", "pid=", "-o", "pgid=", "-o", "args="},
		Timeout: 10 * time.Second, Output: execx.Stdout,
	})
	if err != nil {
		return
	}
	for _, group := range markedGroups(res.Out, checkoutMark(path)) {
		// Asked first: git takes its lock files with it.
		_ = syscall.Kill(-group, syscall.SIGTERM)
		if !groupGone(group, endGrace) {
			_ = syscall.Kill(-group, syscall.SIGKILL)
			groupGone(group, time.Second)
		}
	}
}

// markedGroups reads from ps the process groups led by a git that carries
// mark: an agent asked about one carries the words too. The runner starts each
// git as the leader of its own (KillGroup).
func markedGroups(table, mark string) []int {
	var groups []int
	for _, line := range strings.Split(table, "\n") {
		if !strings.Contains(line, mark) {
			continue
		}
		fields := strings.Fields(line)
		pid, err := strconv.Atoi(fields[0])
		if err == nil && pid > 1 && len(fields) > 2 && fields[1] == fields[0] &&
			(filepath.Base(fields[2]) == "git" || spacedGit(line)) {
			groups = append(groups, pid)
		}
	}
	return groups
}

// spacedGit reports whether a line of ps runs a git whose path has spaces, as
// one inside an app does once a wrapper or Apple's own git started it. ps does
// not quote them, so what stands before the first setting must be a file:
// `/usr/bin/agent why does /usr/bin/git` is none.
func spacedGit(line string) bool {
	command, _, _ := strings.Cut(line, " -c ")
	from := strings.Index(command, "/")
	if from < 0 || filepath.Base(command) != "git" || strings.Trim(command[:from], " 0123456789") != "" {
		return false
	}
	info, err := os.Stat(command[from:])
	return err == nil && info.Mode().IsRegular()
}

// groupGone reports whether a process group ended within limit.
func groupGone(group int, limit time.Duration) bool {
	for deadline := time.Now().Add(limit); ; time.Sleep(10 * time.Millisecond) {
		if syscall.Kill(-group, 0) != nil {
			return true
		}
		if time.Now().After(deadline) {
			return false
		}
	}
}
