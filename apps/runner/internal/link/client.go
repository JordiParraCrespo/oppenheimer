package link

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/retry"
	"github.com/jordiparracrespo/oppenheimer/packages/go/ws"
)

// Path is where the control plane mounts the runner link, under its `/api/v1`.
const Path = "/api/v1/relay/runner"

// HeartbeatInterval is the protocol's 15 s.
const HeartbeatInterval = 15 * time.Second

// Ladder is the reconnect ladder, with jitter applied on top.
var Ladder = []time.Duration{500 * time.Millisecond, time.Second, 2 * time.Second, 5 * time.Second, 10 * time.Second, 30 * time.Second}

// PingInterval is how often the runner pings the control plane, and
// PingTimeout how long a pong may take. A link whose TCP connection died
// without a close (a NAT that forgot it, a laptop lid) otherwise looks up until
// a write happens to time out; two missed intervals are enough to redial.
const (
	PingInterval = 15 * time.Second
	PingTimeout  = 2 * PingInterval
)

// ErrUnpaired is what Run stops on: the control plane refused this host with
// HTTP 410 at the handshake or closed its link with CloseUnpaired. It is the
// one refusal that is not retried — a host the user unpaired will never be
// taken back, and redialling it forever would be noise in two logs.
var ErrUnpaired = errors.New("this host was unpaired by the control plane")

// ErrWipe rides along with ErrUnpaired when the close carried
// CloseReasonWipe: the owner also asked for everything the sessions made on
// this machine to be removed. Only a live link carries it — the handshake's
// 410 says no more than "unpaired".
var ErrWipe = errors.New("the control plane asked for this host to be cleaned up")

// Handler is what the composition root supplies: what each control-plane
// message does, and what happens when the link comes and goes.
type Handler interface {
	// Hello builds the first frame's body for a fresh dial: host facts and the
	// snapshot of what this runner holds.
	Hello(ctx context.Context) (Hello, error)
	// Heartbeat builds the periodic report.
	Heartbeat(ctx context.Context) (Heartbeat, error)
	// Connected runs after welcome, once per epoch.
	Connected(ctx context.Context, epoch uint64)
	// Disconnected runs when a link drops, before the next dial.
	Disconnected(epoch uint64)
	// Message is one control frame from the control plane.
	Message(ctx context.Context, msg Message)
	// Frame is one binary frame: a browser's keystrokes for the attachment
	// the id names.
	Frame(ctx context.Context, attachmentID uint32, bytes []byte)
}

// Options configure the client.
type Options struct {
	// ControlPlaneURL is the bare origin the host was paired with.
	ControlPlaneURL string
	// Token mints the per-dial boot JWT.
	Token func(ctx context.Context) (string, error)
	// Fingerprint is the control plane's key fingerprint the host pinned at
	// registration; a welcome naming another is refused.
	Fingerprint string
	Handler     Handler
	UserAgent   string
	Logger      *slog.Logger
	HTTP        *http.Client
	// Ladder overrides the reconnect ladder, for tests.
	Ladder []time.Duration
	// Heartbeat overrides the interval, for tests.
	Heartbeat time.Duration
	// Ping overrides the ping interval, for tests; the timeout is twice it.
	Ping time.Duration
	// OnUnpaired runs once, just before Run returns ErrUnpaired, so the
	// composition root can record it where `runner status` will read it.
	// wipe is the close's ErrWipe.
	OnUnpaired func(wipe bool)
}

// Client keeps one link open to the control plane for the life of a context.
type Client struct {
	opts   Options
	logger *slog.Logger

	mu    sync.Mutex
	conn  *websocket.Conn
	out   *outbox
	epoch atomic.Uint64
	live  atomic.Bool
	state State
	// trying is when the try under way began, zero between two and on a link
	// that is up.
	trying time.Time
	// steps and serving are what Progress answers.
	steps   atomic.Uint64
	serving atomic.Bool
}

// State is how the link stands, for a person asking why the host is quiet.
type State struct {
	Up bool
	// Since is when it came up, or when it went down: a try that fails does
	// not move it.
	Since time.Time
	// Err is how the last try or link ended, nil while it is up and before
	// the first try ended.
	Err error
	// Held is whether a link ever lasted long enough (held) to say that this
	// version can link. One that comes up and is dropped again each time is not.
	Held bool
	// Faults is how many tries and links in a row ended on this version's own
	// account (errFault). One that ended for another reason does not count,
	// and a link that held starts it over.
	Faults int
	// Stalled is whether the try under way takes longer than one ever should.
	// Err is then about a try before it, and says nothing of this one.
	Stalled bool
}

// held is how long a link lasts before it says that this version can link: a
// bug may be met only once the link is up.
const held = time.Minute

// The kinds of Hint that refuse a hello.
const (
	// HintUpdateRequired asks a runner too old for the control plane to update.
	HintUpdateRequired = "update_required"
	// HintBlocked tells one too new for the control plane to wait.
	HintBlocked = "blocked"
)

// errFault is a try or a link that ended on this version's own account: a bug,
// or a control plane that was reached and does not take what it says (a hello
// it cannot read, a token it does not accept, a protocol newer than its own).
// One that asks for an update instead (HintUpdateRequired) is not this error.
var errFault = errors.New("this runner failed to link")

func fault(err error) error { return fmt.Errorf("%w: %w", errFault, err) }

// New builds a client; Run dials.
func New(opts Options) (*Client, error) {
	if opts.Handler == nil || opts.Token == nil {
		return nil, errors.New("link: a handler and a token minter are required")
	}
	if opts.Logger == nil {
		opts.Logger = slog.Default()
	}
	if opts.Ladder == nil {
		opts.Ladder = Ladder
	}
	if opts.Heartbeat == 0 {
		opts.Heartbeat = HeartbeatInterval
	}
	if opts.Ping == 0 {
		opts.Ping = PingInterval
	}
	if opts.HTTP == nil {
		opts.HTTP = &http.Client{Timeout: 30 * time.Second}
	}
	if _, err := dialURL(opts.ControlPlaneURL); err != nil {
		return nil, err
	}
	return &Client{opts: opts, logger: opts.Logger, state: State{Up: false, Since: time.Now(), Err: nil, Held: false, Faults: 0, Stalled: false}}, nil
}

// dialURL turns the paired origin into the link's WebSocket URL.
func dialURL(origin string) (string, error) {
	u, err := url.Parse(strings.TrimRight(origin, "/"))
	if err != nil || u.Host == "" {
		return "", fmt.Errorf("link: control plane URL %q is not usable", origin)
	}
	switch u.Scheme {
	case "https":
		u.Scheme = "wss"
	case "http":
		u.Scheme = "ws"
	default:
		return "", fmt.Errorf("link: control plane URL %q is not http(s)", origin)
	}
	u.Path = Path
	u.RawQuery = ""
	return u.String(), nil
}

// Epoch is the reconnect generation of the current link, as the control plane
// allocated it on welcome: frames and callbacks from an older epoch are
// dropped by whoever holds one, and the control plane's log names the same
// number. Zero before the first welcome.
func (c *Client) Epoch() uint64 { return c.epoch.Load() }

// State is how the link stands now.
func (c *Client) State() State {
	c.mu.Lock()
	defer c.mu.Unlock()
	state := c.state
	if state.Up && time.Since(state.Since) >= held {
		state.Held, state.Faults = true, 0
	}
	state.Stalled = !c.trying.IsZero() && time.Since(c.trying) >= held
	return state
}

// begin notes that a try is under way.
func (c *Client) begin() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.trying = time.Now()
}

// note keeps how the link stands.
func (c *Client) note(up bool, err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.trying = time.Time{}
	if c.state.Up && !up && time.Since(c.state.Since) >= held {
		c.state.Held, c.state.Faults = true, 0
	}
	if c.state.Up != up {
		c.state.Up, c.state.Since = up, time.Now()
	}
	c.state.Err = err
	if errors.Is(err, errFault) {
		c.state.Faults++
	}
}

// Progress is for whoever watches that the client is not stuck: steps grows
// with every try and every wait between two, each of which is bounded, and
// serving says that a link is up and being read.
func (c *Client) Progress() (steps uint64, serving bool) { return c.steps.Load(), c.serving.Load() }

// Live reports whether a link is up right now.
func (c *Client) Live() bool { return c.live.Load() }

// Run dials and keeps dialling until ctx ends. Every dial mints a fresh boot
// token; a refusal with `update_required` is surfaced to the handler as a
// hint message and then treated like any other drop. The exception is
// ErrUnpaired, which ends Run: nothing a redial could do would change it.
func (c *Client) Run(ctx context.Context) error {
	// ±10 % jitter, so a fleet that lost the same relay does not redial as one.
	backoff := retry.Backoff{Steps: c.opts.Ladder, Jitter: 0.1}
	for {
		start := time.Now()
		c.steps.Add(1)
		c.begin()
		var err error
		if bug := crash.Contain("linking to the control plane", func() { err = c.dialOnce(ctx) }); bug != nil {
			err = fault(bug)
		}
		c.steps.Add(1)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		c.note(false, err)
		if errors.Is(err, ErrUnpaired) {
			c.logger.Error("the control plane unpaired this host; the link will not redial",
				slog.Any("error", err))
			if c.opts.OnUnpaired != nil {
				c.opts.OnUnpaired(errors.Is(err, ErrWipe))
			}
			return err
		}
		// A link that held for a while resets the ladder: the next drop is a
		// fresh incident, not the same one.
		if time.Since(start) > 30*time.Second {
			backoff.Reset()
		}
		delay := backoff.Next()
		c.logger.Warn("control-plane link down; redialling",
			slog.Any("error", err), slog.Duration("in", delay))
		if err := retry.Wait(ctx, delay); err != nil {
			return err
		}
	}
}

// dialOnce runs one link from dial to drop. Whatever ended it, a close with
// CloseUnpaired — at hello or mid-link — comes back as ErrUnpaired, and with
// ErrWipe too when its reason is CloseReasonWipe.
func (c *Client) dialOnce(ctx context.Context) error {
	err := c.dialAndServe(ctx)
	if err == nil || websocket.CloseStatus(err) != CloseUnpaired {
		return err
	}
	var closed websocket.CloseError
	if errors.As(err, &closed) && closed.Reason == CloseReasonWipe {
		return fmt.Errorf("%w: %w: %w", ErrUnpaired, ErrWipe, err)
	}
	return fmt.Errorf("%w: %w", ErrUnpaired, err)
}

func (c *Client) dialAndServe(ctx context.Context) error {
	token, err := c.opts.Token(ctx)
	if err != nil {
		return fault(fmt.Errorf("mint boot token: %w", err))
	}
	target, _ := dialURL(c.opts.ControlPlaneURL)
	header := http.Header{}
	header.Set("Authorization", "Bearer "+token)
	if c.opts.UserAgent != "" {
		header.Set("User-Agent", c.opts.UserAgent)
	}
	dialCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	conn, resp, err := websocket.Dial(dialCtx, target, &websocket.DialOptions{
		HTTPClient: c.opts.HTTP, HTTPHeader: header,
	})
	cancel()
	if resp != nil && resp.Body != nil {
		// The handshake response carries nothing the link reads; a refusal's
		// status is enough for the log.
		_ = resp.Body.Close()
	}
	if err != nil {
		if resp != nil && resp.StatusCode == http.StatusGone &&
			resp.Header.Get(RefusalHeader) == RefusalUnpaired {
			return fmt.Errorf("%w: dial refused with HTTP 410", ErrUnpaired)
		}
		if resp != nil && resp.StatusCode == http.StatusUnauthorized {
			return fault(errors.New("dial refused: HTTP 401"))
		}
		if resp != nil {
			return fmt.Errorf("dial refused: HTTP %d", resp.StatusCode)
		}
		return fmt.Errorf("dial: %w", err)
	}
	// The control plane holds itself to the same cap it holds the runner to:
	// anything bigger is not a frame of this protocol.
	conn.SetReadLimit(MaxFrameBytes)
	defer conn.CloseNow() //nolint:errcheck // a closing link has nothing to report

	linkCtx, stop := context.WithCancel(ctx)
	defer stop()

	hello, err := c.opts.Handler.Hello(linkCtx)
	if err != nil {
		return fault(fmt.Errorf("build hello: %w", err))
	}
	hello.Type = "hello"
	hello.Protocol = Range{Min: ProtocolVersion, Max: ProtocolVersion}
	hello, fit, held := fitHello(hello)
	logHelloFit(c.logger, fit, len(hello.Sessions), held)
	if err := writeJSON(linkCtx, conn, hello); err != nil {
		return fmt.Errorf("send hello: %w", err)
	}

	welcome, err := c.readWelcome(linkCtx, conn)
	if err != nil {
		return err
	}
	if c.opts.Fingerprint != "" && !strings.EqualFold(welcome.KeyFingerprint, c.opts.Fingerprint) {
		// The host pins the control plane's key at registration and refuses
		// any other. The socket is TLS-authenticated already; this catches a
		// control plane that was re-keyed without re-pairing its hosts.
		return fmt.Errorf("control plane key fingerprint %q is not the pinned %q",
			welcome.KeyFingerprint, c.opts.Fingerprint)
	}

	if welcome.Epoch == 0 || welcome.Epoch <= c.epoch.Load() {
		// The control plane allocates epochs upward per host; one that does not
		// move is a relay replaying an old welcome, and is not a link.
		return fmt.Errorf("welcome epoch %d is not newer than %d", welcome.Epoch, c.epoch.Load())
	}
	epoch := welcome.Epoch
	c.epoch.Store(epoch)
	out := newOutbox()
	c.mu.Lock()
	c.conn, c.out = conn, out
	c.mu.Unlock()
	c.live.Store(true)
	defer func() {
		c.serving.Store(false)
		c.live.Store(false)
		c.mu.Lock()
		if c.conn == conn {
			c.conn, c.out = nil, nil
		}
		c.mu.Unlock()
		// Wakes every pump blocked on a full queue: the link they wrote to is gone.
		out.close()
		c.opts.Handler.Disconnected(epoch)
	}()

	c.logger.Info("control-plane link up", slog.String("host", welcome.HostID), slog.Uint64("epoch", epoch))
	c.opts.Handler.Connected(linkCtx, epoch)
	// Up only from here: a handler that hangs above leaves a link nobody reads,
	// which must not count as one that held.
	c.serving.Store(true)
	c.note(true, nil)

	errc := make(chan error, 3)
	// A bug in one ends this link, as any error does, and the next dial starts
	// afresh.
	loop := func(doing string, run func() error) {
		crash.GoOr(doing, func() { errc <- run() }, func(err error) { errc <- fault(err) })
	}
	loop("writing to the link", func() error { return c.writeLoop(linkCtx, conn, out) })
	loop("sending heartbeats", func() error { return c.heartbeatLoop(linkCtx) })
	loop("reading the link", func() error { return c.readLoop(linkCtx, conn) })
	err = <-errc
	stop()
	return err
}

func (c *Client) readWelcome(ctx context.Context, conn *websocket.Conn) (Welcome, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	kind, data, err := conn.Read(ctx)
	if websocket.CloseStatus(err) == CloseHelloExpected {
		return Welcome{}, fault(fmt.Errorf("the control plane could not read the hello: %w", err))
	}
	if err != nil {
		return Welcome{}, fmt.Errorf("read welcome: %w", err)
	}
	if kind != websocket.MessageText {
		return Welcome{}, errors.New("welcome expected, got a binary frame")
	}
	var env Envelope
	if err := json.Unmarshal(data, &env); err != nil {
		return Welcome{}, fmt.Errorf("welcome expected: %w", err)
	}
	switch env.Type {
	case "welcome":
		var welcome Welcome
		if err := json.Unmarshal(data, &welcome); err != nil {
			return Welcome{}, fmt.Errorf("decode welcome: %w", err)
		}
		return welcome, nil
	case "hint":
		// Refused at hello, with the reason: surfaced so the update loop can
		// act on `update_required` rather than the runner redialling forever.
		c.opts.Handler.Message(ctx, Message{Type: env.Type, Raw: data})
		var hint Hint
		_ = json.Unmarshal(data, &hint)
		err := fmt.Errorf("refused at hello: %s %s", hint.Kind, hint.Detail)
		if hint.Kind == HintBlocked {
			err = fault(err)
		}
		return Welcome{}, err
	default:
		return Welcome{}, fmt.Errorf("welcome expected, got %q", env.Type)
	}
}

func (c *Client) readLoop(ctx context.Context, conn *websocket.Conn) error {
	for {
		kind, data, err := conn.Read(ctx)
		if websocket.CloseStatus(err) == CloseHelloExpected {
			return fault(fmt.Errorf("the control plane did not take what this runner sent: %w", err))
		}
		if err != nil {
			return fmt.Errorf("read: %w", err)
		}
		switch kind {
		case websocket.MessageBinary:
			if id, bytes, ok := DecodeFrame(data); ok {
				c.opts.Handler.Frame(ctx, id, bytes)
			}
		case websocket.MessageText:
			var env Envelope
			if err := json.Unmarshal(data, &env); err != nil || env.Type == "" {
				c.logger.Warn("unparseable control frame from the control plane")
				continue
			}
			c.opts.Handler.Message(ctx, Message{Type: env.Type, Raw: data})
		}
	}
}

// writeLoop writes everything the link sends: every send is queued, so a PTY
// reader and a heartbeat never interleave a frame, and the outbox decides the
// order (control first, then attachments in turn). Pings go out between two
// frames.
//
// A ping waits for its pong without holding the frames up; on a link that has
// died it waits until the timeout, which is what ends the link. The read loop
// is what receives the pong, so a ping cannot complete on a link nobody reads.
func (c *Client) writeLoop(ctx context.Context, conn *websocket.Conn, out *outbox) error {
	return ws.Pump(ctx, conn, outboxSource{out}, ws.PumpOptions{
		PingInterval: c.opts.Ping,
		PingTimeout:  2 * c.opts.Ping,
		WriteTimeout: 30 * time.Second,
	})
}

// outboxSource is the outbox as the pump reads it: the marker byte a frame is
// queued with says binary (0) or text, and is not written.
type outboxSource struct{ out *outbox }

func (s outboxSource) Next() (ws.Frame, <-chan struct{}, error) {
	frame, ready, err := s.out.poll()
	if frame == nil {
		return ws.Frame{}, ready, err
	}
	return ws.Frame{Binary: frame[0] == 0, Data: frame[1:]}, nil, nil
}

func (c *Client) heartbeatLoop(ctx context.Context) error {
	ticker := time.NewTicker(c.opts.Heartbeat)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
			beat, err := c.opts.Handler.Heartbeat(ctx)
			if err != nil {
				c.logger.Warn("heartbeat could not be built", slog.Any("error", err))
				continue
			}
			beat.Type = "heartbeat"
			// Fitted as hello is, but quietly: nothing reconciles on a
			// heartbeat's list, and the hello already said so once per link.
			beat, fit, held := fitHeartbeat(beat)
			if fit == FitTruncated {
				c.logger.Debug("heartbeat session list truncated to fit the frame cap",
					slog.Int("sent", len(beat.Sessions)), slog.Int("sessions", held))
			}
			// A heartbeat that cannot be queued is skipped, not fatal: the next
			// one says the same thing, and the ping loop is what decides the link
			// is dead.
			if err := c.Send(beat); err != nil {
				if errors.Is(err, ErrBackpressure) {
					c.logger.Warn("heartbeat skipped; control queue full")
					continue
				}
				return err
			}
		}
	}
}

// ErrNotConnected is what Send answers between links.
var ErrNotConnected = errors.New("link: not connected")

// ErrBackpressure is what Send answers when the control queue is full: the
// frame is not queued, the link stays up.
var ErrBackpressure = errors.New("link: send queue full")

// ErrFrameTooLarge is what Send and SendFrame answer for a frame over
// MaxFrameBytes. It is not queued: the control plane would close the whole
// link with 1009 on it, and every redial would send it again.
var ErrFrameTooLarge = errors.New("link: frame over the protocol's size cap")

// Send queues a JSON control frame, ahead of the attachments' frames. It never
// blocks. An attachment.closed is the exception: it waits behind the frames
// its attachment already queued, which the control plane would drop once it
// has read the close.
func (c *Client) Send(message any) error {
	body, err := encodeControl(message)
	if err != nil {
		return err
	}
	out := c.outbox()
	if out == nil {
		return ErrNotConnected
	}
	frame := append([]byte{1}, body...)
	if closed, ok := message.(AttachmentClosed); ok {
		err = out.pushControlAfter(closed.AttachmentID, frame)
	} else {
		err = out.pushControl(frame)
	}
	if err != nil {
		if errors.Is(err, errOutboxClosed) {
			return ErrNotConnected
		}
		return err
	}
	return nil
}

// SendFrame queues a PTY frame for an attachment. It blocks while that
// attachment already has a full queue — the bytes are never dropped — and
// answers ErrNotConnected when there is no link or the link goes while it
// waits.
func (c *Client) SendFrame(ctx context.Context, attachmentID uint32, bytes []byte) error {
	if FrameHeader+len(bytes) > MaxFrameBytes {
		return fmt.Errorf("%w: %d bytes for attachment %d", ErrFrameTooLarge, FrameHeader+len(bytes), attachmentID)
	}
	out := c.outbox()
	if out == nil {
		return ErrNotConnected
	}
	frame := make([]byte, 1+FrameHeader+len(bytes))
	binary.BigEndian.PutUint32(frame[1:], attachmentID)
	copy(frame[1+FrameHeader:], bytes)
	if err := out.pushFrame(ctx, attachmentID, frame); err != nil {
		if errors.Is(err, errOutboxClosed) {
			return ErrNotConnected
		}
		return err
	}
	return nil
}

func (c *Client) outbox() *outbox {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.out
}

// encodeControl marshals a control frame and holds it to MaxFrameBytes.
func encodeControl(message any) ([]byte, error) {
	body, err := json.Marshal(message)
	if err != nil {
		return nil, err
	}
	if len(body) > MaxFrameBytes {
		var env Envelope
		_ = json.Unmarshal(body, &env)
		return nil, fmt.Errorf("%w: %s is %d bytes", ErrFrameTooLarge, env.Type, len(body))
	}
	return body, nil
}

func writeJSON(ctx context.Context, conn *websocket.Conn, v any) error {
	body, err := encodeControl(v)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	return conn.Write(ctx, websocket.MessageText, body)
}
