package daemon

import (
	"context"
	"sync"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// hostCommands are the commands from a shell on the host the daemon is at work
// on. Each outlives the client that asked for it and ends with the daemon,
// which waits for it, so none is left changing a session nobody holds.
// The zero value is ready to use.
type hostCommands struct {
	mu      sync.Mutex
	stopped bool
	cancels map[int]context.CancelFunc
	next    int
	running sync.WaitGroup
}

// begin is the context a command works on: what ctx carries, without its end.
// done says the command is over.
func (c *hostCommands) begin(ctx context.Context) (work context.Context, done func()) {
	work, cancel := context.WithCancel(context.WithoutCancel(ctx))
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.stopped {
		cancel()
		return work, func() {}
	}
	if c.cancels == nil {
		c.cancels = map[int]context.CancelFunc{}
	}
	id := c.next
	c.next++
	c.cancels[id] = cancel
	c.running.Add(1)
	return work, func() {
		cancel()
		c.mu.Lock()
		defer c.mu.Unlock()
		delete(c.cancels, id)
		c.running.Done()
	}
}

// cutShort is why a command failed, for one the daemon's own end cut short:
// it can be asked again once a daemon is back.
func (c *hostCommands) cutShort(err error) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	if err == nil || !c.stopped {
		return err
	}
	p := problem.From(err)
	return p.WithDetail("%s. The runner was stopping and cut this short; try again in a moment", p.Detail)
}

// underWay counts them: an update waits for a moment with none.
func (c *hostCommands) underWay() int {
	c.mu.Lock()
	defer c.mu.Unlock()
	return len(c.cancels)
}

// stop cancels every command, and any that comes later.
func (c *hostCommands) stop() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.stopped = true
	for _, cancel := range c.cancels {
		cancel()
	}
}

// wait returns once every command is over.
func (c *hostCommands) wait() { c.running.Wait() }
