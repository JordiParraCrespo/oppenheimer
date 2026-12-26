package ws

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"time"

	"github.com/coder/websocket"
)

// Frame is one message to write.
type Frame struct {
	Binary bool
	Data   []byte
}

// Source is where a pump's frames come from. Next never blocks. It returns
// either the next frame with a nil ready channel; or no frame and a ready
// channel that closes when there may be one; or an error once the source is
// closed, which the pump returns as it is.
type Source interface {
	Next() (frame Frame, ready <-chan struct{}, err error)
}

// PumpOptions bound a pump's writes and pings.
type PumpOptions struct {
	// PingInterval is how often a ping is written; zero writes none.
	PingInterval time.Duration
	// PingTimeout bounds a ping: it waits for its pong, so on an idle dead
	// peer this is what ends the pump. A frame whose write is stuck holds the
	// ping back, and is WriteTimeout's to end.
	PingTimeout time.Duration
	// WriteTimeout bounds one frame's write.
	WriteTimeout time.Duration
}

// ErrWrite and ErrPing say which of a pump's writes failed; the error a pump
// returns wraps one of them and the socket's own error, reading "write: …"
// or "ping: …".
var (
	ErrWrite = errors.New("write")
	ErrPing  = errors.New("ping")
)

// failedWrite is what a failed write or ping of kind (ErrWrite or ErrPing)
// returns: ctx's error once ctx is done, the failure wrapped in kind otherwise.
func failedWrite(ctx context.Context, err, kind error) error {
	if ctxErr := ctx.Err(); ctxErr != nil {
		return ctxErr
	}
	return fmt.Errorf("%w: %w", kind, err)
}

// Pump writes to conn: frames from src in the order src gives them, and a
// ping every PingInterval. The pings run beside the frames, since a ping
// waits for its pong and the frames must not wait with it; the socket lets a
// ping in between two frames, so a busy one still pings.
// It returns the first write or ping error, src's error, or ctx's. A write or
// ping that fails once ctx is done reports ctx's error: that is shutdown, not
// a failed peer. No ping is left running when it returns.
func Pump(ctx context.Context, conn *websocket.Conn, src Source, opts PumpOptions) error {
	return pump(ctx, conn, &sourceAdapter{src: src}, opts)
}

// PumpChan is Pump over a channel of text frames, for a writer fed by
// publishers that enqueue on a bounded channel (a Source's ready channel
// cannot be had from a plain channel without a goroutine per socket). It
// returns nil once done closes or frames is closed, and otherwise what Pump
// returns.
func PumpChan(ctx context.Context, conn *websocket.Conn, frames <-chan []byte, done <-chan struct{}, opts PumpOptions) error {
	err := pump(ctx, conn, chanSource{frames: frames, done: done}, opts)
	if errors.Is(err, errStopped) {
		return nil
	}
	return err
}

// source is what the one loop reads from: a frame now if there is one, and
// otherwise a wait for a frame or ctx.
type source interface {
	poll() (frame Frame, ok bool, err error)
	wait(ctx context.Context) (frame Frame, ok bool, err error)
}

func pump(ctx context.Context, conn *websocket.Conn, src source, opts PumpOptions) error {
	if opts.PingInterval <= 0 {
		return writeFrames(ctx, conn, src, opts)
	}
	// A failed ping ends the frames, with the failure as pinged's cause.
	pinged, stop := context.WithCancelCause(ctx)
	var pings sync.WaitGroup
	pings.Add(1)
	go func() {
		defer pings.Done()
		stop(pingEvery(pinged, conn, opts))
	}()
	err := writeFrames(pinged, conn, src, opts)
	stop(nil)
	pings.Wait()
	if cause := context.Cause(pinged); ctx.Err() == nil && errors.Is(cause, ErrPing) {
		return cause
	}
	return err
}

// pingEvery pings conn until one fails or ctx ends, and returns which.
func pingEvery(ctx context.Context, conn *websocket.Conn, opts PumpOptions) error {
	ticker := time.NewTicker(opts.PingInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
		if err := ping(ctx, conn, opts.PingTimeout); err != nil {
			return err
		}
	}
}

// ping waits for one pong. The library gives a ping five seconds of its own
// to be written, and gives up on it when a frame takes longer than that to
// go out: the socket is as it was, so the ping is tried again. When it is the
// ping's own write that got stuck the library has closed the socket, and the
// next try says so.
func ping(ctx context.Context, conn *websocket.Conn, timeout time.Duration) error {
	for {
		pingCtx, cancel := context.WithTimeout(ctx, timeout)
		err := conn.Ping(pingCtx)
		unwritten := errors.Is(err, context.DeadlineExceeded) && pingCtx.Err() == nil
		cancel()
		switch {
		case err == nil:
			return nil
		case !unwritten:
			return failedWrite(ctx, err, ErrPing)
		}
	}
}

func writeFrames(ctx context.Context, conn *websocket.Conn, src source, opts PumpOptions) error {
	for {
		// A busy source never waits, so this is where it sees ctx end.
		if err := ctx.Err(); err != nil {
			return err
		}
		frame, ok, err := src.poll()
		if err == nil && !ok {
			frame, ok, err = src.wait(ctx)
		}
		if err != nil {
			return err
		}
		if !ok {
			continue
		}
		kind := websocket.MessageText
		if frame.Binary {
			kind = websocket.MessageBinary
		}
		writeCtx, cancel := context.WithTimeout(ctx, opts.WriteTimeout)
		err = conn.Write(writeCtx, kind, frame.Data)
		cancel()
		if err != nil {
			return failedWrite(ctx, err, ErrWrite)
		}
	}
}

// sourceAdapter keeps the ready channel a Source handed out with no frame,
// for the wait that follows.
type sourceAdapter struct {
	src   Source
	ready <-chan struct{}
}

func (a *sourceAdapter) poll() (Frame, bool, error) {
	frame, ready, err := a.src.Next()
	if err != nil {
		return Frame{}, false, err
	}
	a.ready = ready
	return frame, ready == nil, nil
}

func (a *sourceAdapter) wait(ctx context.Context) (Frame, bool, error) {
	select {
	case <-ctx.Done():
		return Frame{}, false, ctx.Err()
	case <-a.ready:
		return Frame{}, false, nil
	}
}

// errStopped is a channel source's end: done closed, or the channel did.
var errStopped = errors.New("ws: pump source stopped")

type chanSource struct {
	frames <-chan []byte
	done   <-chan struct{}
}

func (c chanSource) poll() (Frame, bool, error) {
	select {
	case <-c.done:
		return Frame{}, false, errStopped
	case data, open := <-c.frames:
		if !open {
			return Frame{}, false, errStopped
		}
		return Frame{Data: data}, true, nil
	default:
		return Frame{}, false, nil
	}
}

func (c chanSource) wait(ctx context.Context) (Frame, bool, error) {
	select {
	case <-c.done:
		return Frame{}, false, errStopped
	case <-ctx.Done():
		return Frame{}, false, ctx.Err()
	case data, open := <-c.frames:
		if !open {
			return Frame{}, false, errStopped
		}
		return Frame{Data: data}, true, nil
	}
}
