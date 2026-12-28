// Package ws writes to a WebSocket. A socket has one writer: Pump sends frames
// from a Source in order and pings beside them, so an idle connection stays
// open and a dead peer is noticed.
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

func writeFrames(ctx context.Context, conn *websocket.Conn, src Source, opts PumpOptions) error {
	for {
		// A busy source never waits, so this is where it sees ctx end.
		if err := ctx.Err(); err != nil {
			return err
		}
		frame, ready, err := src.Next()
		if err != nil {
			return err
		}
		if ready != nil {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-ready:
			}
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
