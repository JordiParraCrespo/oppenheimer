// Package lifecycle starts the long-lived parts of a process in order and
// stops them in reverse, so a part is never running without what it was
// started after.
package lifecycle

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
)

// Part is one long-lived piece of a process: a loop, a server, a store. Every
// function is optional.
type Part struct {
	// Name says what the part is, in a log line or an error. It is unique in
	// its group.
	Name string
	// Start prepares the part and returns; the next part starts after it. One
	// that fails has closed what it opened: Stop is not called for it.
	Start func(ctx context.Context) error
	// Run is the part's work. It returns when ctx ends, and only once every
	// goroutine it started has. A panic in it does not end the process: Run
	// is called again, later each time.
	Run func(ctx context.Context) error
	// Stop closes what Start opened, after Run returned. ctx is what is left
	// of the group's budget.
	Stop func(ctx context.Context) error
	// Critical parts take the group down with them: one that does not start
	// or whose Run ends, with an error or without, stops the group. Any other
	// part that fails is logged, and the rest go on without it.
	Critical bool
}

// Group is the parts of one process, or of one scope inside it.
type Group struct {
	logger *slog.Logger
	budget time.Duration
	parts  []Part
}

// New is an empty group. budget bounds the whole stop, not each part's.
func New(logger *slog.Logger, budget time.Duration) *Group {
	return &Group{logger: logger, budget: budget}
}

// Add appends parts, which start in the order added. Two parts of one name
// are a wiring mistake, and panic.
func (g *Group) Add(parts ...Part) {
	for _, part := range parts {
		for _, held := range g.parts {
			if held.Name == part.Name {
				panic(fmt.Sprintf("lifecycle: two parts are named %q", part.Name))
			}
		}
		g.parts = append(g.parts, part)
	}
}

// started is a part that is up: cancel ends its Run, done is closed when it
// has returned.
type started struct {
	Part
	cancel context.CancelFunc
	done   chan struct{}
}

// Run starts the parts, waits until ctx ends or a critical part does, and
// stops them in reverse. It returns why the group stopped, nil when it was
// asked to, joined with a part that would not stop in time.
func (g *Group) Run(ctx context.Context) error {
	// One slot each, so a part that ends while the group is already stopping
	// is never left waiting to say so.
	ended := make(chan error, len(g.parts))
	var up []started
	var cause error
start:
	for _, part := range g.parts {
		select {
		case <-ctx.Done():
			break start
		case cause = <-ended:
			return errors.Join(cause, g.stop(ctx, up))
		default:
		}
		if part.Start != nil {
			if err := part.Start(ctx); err != nil {
				if ctx.Err() != nil {
					break
				}
				if part.Critical {
					return errors.Join(fmt.Errorf("%s: %w", part.Name, err), g.stop(ctx, up))
				}
				g.logger.Error("part did not start", slog.String("part", part.Name), slog.Any("error", err))
				continue
			}
		}
		up = append(up, g.run(ctx, part, ended))
	}
	select {
	case <-ctx.Done():
	case cause = <-ended:
	}
	return errors.Join(cause, g.stop(ctx, up))
}

// run starts part's Run on a context of its own: the group's ending is not
// every part's at once, but each one's in its turn.
func (g *Group) run(ctx context.Context, part Part, ended chan<- error) started {
	runCtx, cancel := context.WithCancel(context.WithoutCancel(ctx))
	s := started{Part: part, cancel: cancel, done: make(chan struct{})}
	if part.Run == nil {
		close(s.done)
		return s
	}
	go func() {
		defer close(s.done)
		var err error
		crash.Keep(runCtx, part.Name, func(ctx context.Context) { err = part.Run(ctx) })
		if runCtx.Err() != nil {
			return
		}
		if err != nil {
			err = fmt.Errorf("%s: %w", part.Name, err)
		}
		if part.Critical {
			ended <- err
		} else if err != nil {
			g.logger.Error("part failed", slog.String("part", part.Name), slog.Any("error", err))
		}
	}()
	return s
}

// stop ends the parts in reverse, each after the one before it has stopped. A
// part still going when the budget is spent is named; the rest are told to
// stop and not waited for.
func (g *Group) stop(ctx context.Context, up []started) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), g.budget)
	defer cancel()
	for i := len(up) - 1; i >= 0; i-- {
		stopped := make(chan struct{})
		go func() {
			defer close(stopped)
			g.end(ctx, up[i])
		}()
		select {
		case <-stopped:
			continue
		case <-ctx.Done():
		}
		var rest []string
		for j := i - 1; j >= 0; j-- {
			rest = append(rest, up[j].Name)
			go g.end(ctx, up[j])
		}
		err := fmt.Errorf("%s did not stop within %s", up[i].Name, g.budget)
		if len(rest) > 0 {
			err = fmt.Errorf("%w; not waited for: %s", err, strings.Join(rest, ", "))
		}
		return err
	}
	return nil
}

func (g *Group) end(ctx context.Context, s started) {
	s.cancel()
	<-s.done
	if s.Stop == nil {
		return
	}
	if err := s.Stop(ctx); err != nil {
		g.logger.Warn("part did not stop cleanly", slog.String("part", s.Name), slog.Any("error", err))
	}
}
