package system

import (
	"bytes"
	"context"
	"errors"
	"os/exec"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/link"
	"github.com/jordiparracrespo/oppenheimer/packages/go/execx"
)

var _ app.BotTurnRunner = BotTurns{}

// BotTurns runs a bot's turn with execx: its process group of its own,
// killed with whatever it started when the turn is stopped or runs out of
// time, stdout read line by line as Claude Code prints it.
type BotTurns struct{}

// Run runs proc to its end. A line longer than the link carries is dropped:
// it is one event, and half of one would not parse.
func (BotTurns) Run(ctx context.Context, proc domain.BotTurnProcess, line func(string)) (domain.BotTurnEnd, error) {
	started := time.Now()
	lines := &lineWriter{max: link.BotTurnOutputLineMaxChars, line: line}
	_, err := execx.Run(ctx, execx.Spec{
		Name: proc.Program, Args: proc.Args, Dir: proc.Dir, Env: proc.Env,
		Stdin: strings.NewReader(proc.Stdin), Stream: lines,
		Timeout: proc.Timeout, KillGroup: true, ReapGroup: true,
		Output: execx.Separate, Limit: domain.BotTurnStderrMax,
	})
	lines.flush()
	end := domain.BotTurnEnd{Duration: time.Since(started)}
	var failed *execx.Error
	if errors.As(err, &failed) {
		end.Stderr = lastBytes(stderrOf(failed), domain.BotTurnStderrMax)
	}
	switch {
	case err == nil:
		code := 0
		end.ExitCode = &code
	case failed != nil && failed.TimedOut:
		end.TimedOut = true
	case failed != nil && failed.Canceled:
		end.Stopped = true
	default:
		var exited *exec.ExitError
		switch {
		case errors.As(err, &exited):
			if code := exited.ExitCode(); code >= 0 {
				end.ExitCode = &code
			}
		case errors.Is(err, exec.ErrWaitDelay):
			// It exited, but something it left behind held the output open.
			code := 0
			end.ExitCode = &code
		default:
			return domain.BotTurnEnd{}, execx.Cause(err)
		}
	}
	return end, nil
}

// stderrOf is what the run said on stderr, as the error kept it.
func stderrOf(e *execx.Error) string {
	if e.FirstLine == e.LastLine {
		return e.LastLine
	}
	return e.FirstLine + "\n…\n" + e.LastLine
}

func lastBytes(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[len(s)-n:]
}

// lineWriter hands each complete line written to it to line, without its
// newline; a line past max bytes is dropped whole.
type lineWriter struct {
	max      int
	line     func(string)
	buf      bytes.Buffer
	dropping bool
}

func (w *lineWriter) Write(p []byte) (int, error) {
	n := len(p)
	for len(p) > 0 {
		i := bytes.IndexByte(p, '\n')
		if i < 0 {
			w.add(p)
			return n, nil
		}
		w.add(p[:i])
		w.emit()
		p = p[i+1:]
	}
	return n, nil
}

func (w *lineWriter) add(p []byte) {
	if w.dropping {
		return
	}
	if w.buf.Len()+len(p) > w.max {
		w.dropping = true
		w.buf.Reset()
		return
	}
	w.buf.Write(p)
}

func (w *lineWriter) emit() {
	if !w.dropping && w.buf.Len() > 0 {
		w.line(w.buf.String())
	}
	w.buf.Reset()
	w.dropping = false
}

// flush hands over a last line that had no newline.
func (w *lineWriter) flush() { w.emit() }
