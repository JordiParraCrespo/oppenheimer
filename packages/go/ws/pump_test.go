package ws

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

type message struct {
	kind websocket.MessageType
	data string
}

// peer is the far end of a pumped socket: it counts the pings it answers and
// hands over what it reads, or, when read is false, reads nothing at all, so
// no ping is ever answered.
type peer struct {
	pings    atomic.Int32
	pongWait atomic.Int64 // how long, in nanoseconds, a ping waits for its answer
	messages chan message
}

// dial starts a peer and returns the pumping side's socket, with its reader
// running so a pong can arrive.
func dial(t *testing.T, read bool) (*websocket.Conn, *peer) {
	t.Helper()
	p := &peer{messages: make(chan message, 1024)}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, &websocket.AcceptOptions{
			OnPingReceived: func(context.Context, []byte) bool {
				p.pings.Add(1)
				time.Sleep(time.Duration(p.pongWait.Load()))
				return true
			},
		})
		if err != nil {
			return
		}
		defer c.CloseNow()
		if !read {
			<-r.Context().Done()
			return
		}
		for {
			kind, data, err := c.Read(r.Context())
			if err != nil {
				return
			}
			select {
			case p.messages <- message{kind, string(data)}:
			default:
			}
		}
	}))
	t.Cleanup(srv.Close)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	c, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(srv.URL, "http"), nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { c.CloseNow() })
	c.CloseRead(context.Background())
	return c, p
}

// listSource hands out its frames, then waits forever.
type listSource struct {
	mu     sync.Mutex
	frames []Frame
	never  chan struct{}
}

func (s *listSource) Next() (Frame, <-chan struct{}, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.frames) == 0 {
		return Frame{}, s.never, nil
	}
	frame := s.frames[0]
	s.frames = s.frames[1:]
	return frame, nil, nil
}

// busySource always has a frame waiting.
type busySource struct{}

func (busySource) Next() (Frame, <-chan struct{}, error) {
	return Frame{Data: []byte("x")}, nil, nil
}

// steadySource has a frame every few milliseconds, as a terminal printing
// does, and keeps the longest time between two the pump took.
type steadySource struct {
	mu      sync.Mutex
	last    time.Time
	longest time.Duration
	taken   int
}

const steadyEvery = 5 * time.Millisecond

func (s *steadySource) Next() (Frame, <-chan struct{}, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if wait := steadyEvery - now.Sub(s.last); wait > 0 {
		ready := make(chan struct{})
		time.AfterFunc(wait, func() { close(ready) })
		return Frame{}, ready, nil
	}
	if !s.last.IsZero() {
		s.longest = max(s.longest, now.Sub(s.last))
	}
	s.last = now
	s.taken++
	return Frame{Data: []byte("x")}, nil, nil
}

func pumpOptions(ping time.Duration) PumpOptions {
	return PumpOptions{PingInterval: ping, PingTimeout: time.Second, WriteTimeout: time.Second}
}

func TestPumpWritesFramesInOrderWithTheirKind(t *testing.T) {
	conn, p := dial(t, true)
	src := &listSource{never: make(chan struct{}), frames: []Frame{
		{Data: []byte("first")},
		{Binary: true, Data: []byte{0, 1, 2}},
		{Data: []byte("third")},
	}}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- Pump(ctx, conn, src, pumpOptions(time.Hour)) }()

	want := []message{
		{websocket.MessageText, "first"},
		{websocket.MessageBinary, "\x00\x01\x02"},
		{websocket.MessageText, "third"},
	}
	for i, w := range want {
		select {
		case got := <-p.messages:
			if got != w {
				t.Fatalf("message %d = %+v, want %+v", i, got, w)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("message %d never arrived", i)
		}
	}
	cancel()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Fatalf("Pump = %v, want ctx's error", err)
	}
}

func TestPumpPingsBetweenFramesOnABusySocket(t *testing.T) {
	conn, p := dial(t, true)
	ctx, cancel := context.WithTimeout(context.Background(), 400*time.Millisecond)
	defer cancel()
	err := Pump(ctx, conn, busySource{}, pumpOptions(20*time.Millisecond))
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Pump = %v, want ctx's error", err)
	}
	if n := p.pings.Load(); n < 3 {
		t.Fatalf("%d pings on a socket that never ran out of frames, want several", n)
	}
}

// A ping still waiting for its pong when ctx ends is ctx's error, not a
// ping failure: the socket the library closes on the way out is not news.
func TestPumpReturnsCtxErrorWhenCancelledDuringAPing(t *testing.T) {
	conn, _ := dial(t, false)
	opts := PumpOptions{PingInterval: 10 * time.Millisecond, PingTimeout: 5 * time.Second, WriteTimeout: time.Second}
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(100*time.Millisecond, cancel)
	err := Pump(ctx, conn, &listSource{never: make(chan struct{})}, opts)
	if !errors.Is(err, context.Canceled) || errors.Is(err, ErrPing) {
		t.Fatalf("Pump = %v, want context.Canceled and not a ping failure", err)
	}
}

// A busy source never waits, so ctx ending must still be seen between
// writes, and a write it cut short must not read as a write failure.
func TestPumpReturnsCtxErrorOnABusySocket(t *testing.T) {
	conn, _ := dial(t, true)
	ctx, cancel := context.WithCancel(context.Background())
	time.AfterFunc(50*time.Millisecond, cancel)
	err := Pump(ctx, conn, busySource{}, pumpOptions(time.Hour))
	if !errors.Is(err, context.Canceled) || errors.Is(err, ErrWrite) {
		t.Fatalf("Pump = %v, want context.Canceled and not a write failure", err)
	}
}

func TestPumpEndsWhenAPingGoesUnanswered(t *testing.T) {
	conn, _ := dial(t, false)
	opts := PumpOptions{PingInterval: 20 * time.Millisecond, PingTimeout: 100 * time.Millisecond, WriteTimeout: time.Second}
	src := &listSource{never: make(chan struct{})}
	done := make(chan error, 1)
	go func() { done <- Pump(context.Background(), conn, src, opts) }()
	select {
	case err := <-done:
		if !errors.Is(err, ErrPing) || !strings.HasPrefix(err.Error(), "ping: ") {
			t.Fatalf("Pump = %v, want a ping failure", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Pump kept going on a peer that answers no ping")
	}
}

// Output keeps flowing while a ping waits for its pong. A pump that waits for
// it holds every terminal on the socket for a round trip at each ping.
func TestPumpKeepsWritingWhileAPingWaitsForItsPong(t *testing.T) {
	const roundTrip = 400 * time.Millisecond
	conn, p := dial(t, true)
	p.pongWait.Store(int64(roundTrip))
	src := &steadySource{}
	ctx, cancel := context.WithTimeout(context.Background(), 900*time.Millisecond)
	defer cancel()
	opts := PumpOptions{PingInterval: 50 * time.Millisecond, PingTimeout: 5 * time.Second, WriteTimeout: time.Second}
	if err := Pump(ctx, conn, src, opts); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("Pump = %v, want ctx's error", err)
	}
	if p.pings.Load() == 0 {
		t.Fatal("no ping was sent, so nothing was measured")
	}
	src.mu.Lock()
	defer src.mu.Unlock()
	if src.longest > roundTrip/2 {
		t.Fatalf("output stopped for %s while a ping waited %s for its pong (%d frames)", src.longest, roundTrip, src.taken)
	}
}

// Output that still leaves does not hide a dead peer: the socket's buffer
// takes writes long after the far end stopped answering.
func TestPumpEndsWhenAPingGoesUnansweredUnderOutput(t *testing.T) {
	conn, _ := dial(t, false)
	opts := PumpOptions{PingInterval: 20 * time.Millisecond, PingTimeout: 100 * time.Millisecond, WriteTimeout: time.Second}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := Pump(ctx, conn, &steadySource{}, opts); !errors.Is(err, ErrPing) {
		t.Fatalf("Pump = %v, want a ping failure", err)
	}
}

// stallingConn is a network that takes no bytes while stalled.
type stallingConn struct {
	net.Conn
	mu      sync.Mutex
	resumes chan struct{}
}

func (c *stallingConn) Write(p []byte) (int, error) {
	c.mu.Lock()
	resumes := c.resumes
	c.mu.Unlock()
	if resumes != nil {
		<-resumes
	}
	return c.Conn.Write(p)
}

func (c *stallingConn) stall() (resume func()) {
	resumes := make(chan struct{})
	c.mu.Lock()
	c.resumes = resumes
	c.mu.Unlock()
	return func() {
		c.mu.Lock()
		c.resumes = nil
		c.mu.Unlock()
		close(resumes)
	}
}

// A frame may take up to WriteTimeout to go out, and a ping due meanwhile
// must not end the link sooner. The stall outlasts the five seconds the
// library gives a ping to be written.
func TestPumpOutlivesAFrameStuckLongerThanAPingMayWait(t *testing.T) {
	t.Parallel()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		for {
			if _, _, err := c.Read(r.Context()); err != nil {
				return
			}
		}
	}))
	defer srv.Close()
	var network *stallingConn
	client := &http.Client{Transport: &http.Transport{
		DialContext: func(ctx context.Context, kind, addr string) (net.Conn, error) {
			c, err := (&net.Dialer{}).DialContext(ctx, kind, addr)
			network = &stallingConn{Conn: c}
			return network, err
		},
	}}
	conn, _, err := websocket.Dial(context.Background(), "ws"+strings.TrimPrefix(srv.URL, "http"), &websocket.DialOptions{HTTPClient: client})
	if err != nil {
		t.Fatal(err)
	}
	defer conn.CloseNow()
	conn.CloseRead(context.Background())

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	src := &steadySource{}
	opts := PumpOptions{PingInterval: 300 * time.Millisecond, PingTimeout: 30 * time.Second, WriteTimeout: 30 * time.Second}
	ended := make(chan error, 1)
	resume := network.stall()
	go func() { ended <- Pump(ctx, conn, src, opts) }()
	select {
	case err := <-ended:
		resume()
		t.Fatalf("Pump = %v while a frame was still within its WriteTimeout", err)
	case <-time.After(6 * time.Second):
	}
	resume()
	select {
	case err := <-ended:
		t.Fatalf("Pump = %v once the network came back", err)
	case <-time.After(time.Second):
	}
	src.mu.Lock()
	defer src.mu.Unlock()
	if src.taken < 10 {
		t.Fatalf("%d frames taken, want output flowing again", src.taken)
	}
}

func TestPumpReturnsTheSourcesError(t *testing.T) {
	conn, _ := dial(t, true)
	closed := errors.New("source closed")
	err := Pump(context.Background(), conn, errSource{closed}, pumpOptions(time.Hour))
	if !errors.Is(err, closed) {
		t.Fatalf("Pump = %v, want the source's error", err)
	}
}

type errSource struct{ err error }

func (s errSource) Next() (Frame, <-chan struct{}, error) { return Frame{}, nil, s.err }

func TestPumpChanWritesTextAndStopsOnDone(t *testing.T) {
	conn, p := dial(t, true)
	frames := make(chan []byte, 4)
	done := make(chan struct{})
	result := make(chan error, 1)
	go func() {
		result <- PumpChan(context.Background(), conn, frames, done, pumpOptions(time.Hour))
	}()
	frames <- []byte("one")
	frames <- []byte("two")
	for _, w := range []string{"one", "two"} {
		select {
		case got := <-p.messages:
			if got.kind != websocket.MessageText || got.data != w {
				t.Fatalf("got %+v, want text %q", got, w)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%q never arrived", w)
		}
	}
	close(done)
	select {
	case err := <-result:
		if err != nil {
			t.Fatalf("PumpChan = %v, want nil once done closes", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("PumpChan did not stop when done closed")
	}
}

func TestFailedWriteReportsCtxOnceItIsDone(t *testing.T) {
	cause := errors.New("use of closed network connection")
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	expired, cancelExpired := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancelExpired()

	for _, tc := range []struct {
		name   string
		ctx    context.Context
		kind   error
		want   error
		prefix string
	}{
		{"live ctx, ping", context.Background(), ErrPing, ErrPing, "ping: "},
		{"live ctx, write", context.Background(), ErrWrite, ErrWrite, "write: "},
		{"cancelled ctx", cancelled, ErrPing, context.Canceled, ""},
		{"expired ctx", expired, ErrWrite, context.DeadlineExceeded, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := failedWrite(tc.ctx, cause, tc.kind)
			if !errors.Is(err, tc.want) {
				t.Fatalf("failedWrite = %v, want %v", err, tc.want)
			}
			if tc.prefix != "" && (!errors.Is(err, cause) || !strings.HasPrefix(err.Error(), tc.prefix)) {
				t.Fatalf("failedWrite = %q, want %q wrapping the cause", err, tc.prefix)
			}
			if tc.prefix == "" && (errors.Is(err, ErrPing) || errors.Is(err, ErrWrite)) {
				t.Fatalf("failedWrite = %v, want ctx's error alone", err)
			}
		})
	}
}
