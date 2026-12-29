package app

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/crash"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/wiretext"
)

const (
	// BatchMax is how many messages one `whatsapp.messages` carries
	// (`WHATSAPP_BATCH_MAX_MESSAGES`).
	BatchMax = 50
	// pendingRead is how many waiting messages one flush reads.
	pendingRead = 500
	// ackTimeout is how long a batch the link took waits for its ack before
	// it is sent again; a new link sends everything unacked at once.
	ackTimeout = time.Minute
	// retryEvery is how often what waits is offered to the link again.
	retryEvery = 15 * time.Second
)

// Options are the service's dependencies.
type Options struct {
	Device Device
	Outbox Outbox
	// Kept keeps the voice notes and images the control plane may ask for;
	// nil keeps none, and every ask is WA_005.
	Kept   KeptMedia
	Logger *slog.Logger
	// Budget is the host's own send limit; nil is domain.SendsPerMinute and
	// domain.SendsPerDay.
	Budget *domain.Budget
	// Now is the clock; nil is time.Now.
	Now func() time.Time
}

// Service is the host's one WhatsApp linked device.
type Service struct {
	device Device
	outbox Outbox
	kept   KeptMedia
	logger *slog.Logger
	budget *domain.Budget
	now    func() time.Time

	// work is the goroutines Start leaves behind.
	work sync.WaitGroup

	mu        sync.Mutex
	opened    bool
	status    domain.Status
	pairing   bool
	pairedAt  time.Time
	publisher Publisher
	// chats is the device's last list of chats, handed to every new link.
	chats []domain.KnownChat
	// identities is the device's last list of moves to another phone, handed
	// to every new link.
	identities []domain.IdentityChange
	// inFlight is when each message was last handed to the link, until its
	// ack; a flush skips what was handed on less than ackTimeout ago.
	inFlight map[string]time.Time
	// flushing serialises flushes: messages arriving fast flush once.
	flushing sync.Mutex
}

// New builds the service; nothing is opened until Start.
func New(opts Options) *Service {
	budget := opts.Budget
	if budget == nil {
		budget = domain.NewBudget(domain.SendsPerMinute, domain.SendsPerDay)
	}
	now := opts.Now
	if now == nil {
		now = time.Now
	}
	logger := opts.Logger
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{
		device: opts.Device, outbox: opts.Outbox, kept: opts.Kept, logger: logger, budget: budget, now: now,
		status: domain.Status{State: domain.StateUnlinked}, inFlight: map[string]time.Time{},
	}
}

// SetPublisher names the link the service reports to.
func (s *Service) SetPublisher(p Publisher) {
	s.mu.Lock()
	s.publisher = p
	s.mu.Unlock()
}

// Run is Start for as long as ctx lives; it returns once the device is
// disconnected and its store closed.
func (s *Service) Run(ctx context.Context) error {
	if err := s.Start(ctx); err != nil {
		return err
	}
	<-ctx.Done()
	// First, because it is what ends a connection still being made.
	s.device.Close()
	s.work.Wait()
	return nil
}

// Start opens the stored device and, when there is one, connects it, then
// keeps offering the link what waits for it until ctx ends.
func (s *Service) Start(ctx context.Context) error {
	paired, err := s.device.Open(ctx, s)
	if err != nil {
		return err
	}
	s.mu.Lock()
	s.opened = true
	if paired.Phone != "" {
		s.status = domain.Status{State: domain.StateConnecting, Phone: paired.Phone, Name: paired.Name}
	}
	s.mu.Unlock()
	if paired.Phone != "" {
		crash.GoIn(&s.work, "connecting WhatsApp", func() {
			if err := s.device.Connect(ctx); err != nil && ctx.Err() == nil {
				s.logger.Warn("whatsapp: the stored device did not connect; it keeps trying", slog.Any("error", err))
			}
		})
	}
	crash.GoIn(&s.work, "offering WhatsApp's messages again", func() {
		crash.Keep(ctx, "offering WhatsApp's messages again", s.retry)
	})
	return nil
}

func (s *Service) retry(ctx context.Context) {
	ticker := time.NewTicker(retryEvery)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.Flush(ctx)
		}
	}
}

// Status is how the device stands.
func (s *Service) Status() domain.Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// LinkUp is a new control-plane link: it is told how the device stands, and
// handed every message still unacknowledged.
func (s *Service) LinkUp(ctx context.Context) {
	s.mu.Lock()
	s.inFlight = map[string]time.Time{}
	s.mu.Unlock()
	s.publish()
	s.publishChats()
	s.publishIdentities()
	s.Flush(ctx)
}

// Link pairs a new device: the codes go to the link as they come, and it
// returns once the phone scanned one or pairing ended. A host that holds a
// device refuses; a pairing already running carries on, and the link is told
// where it stands.
func (s *Service) Link(ctx context.Context) error {
	s.mu.Lock()
	switch {
	case !s.opened:
		s.mu.Unlock()
		return domain.ErrNotConnected.WithDetail("the WhatsApp store is not open on this host")
	case s.status.Phone != "":
		s.mu.Unlock()
		return domain.ErrAlreadyLinked.WithDetail("%s is linked; unlink it first", s.status.Phone)
	case s.pairing:
		s.mu.Unlock()
		s.publish()
		return nil
	}
	s.pairing = true
	s.mu.Unlock()

	paired, err := s.device.Pair(ctx, func(code string, expires time.Time) {
		s.set(domain.Status{State: domain.StatePairing, QR: code, QRExpiresAt: expires})
	})
	s.mu.Lock()
	s.pairing = false
	if err != nil {
		s.mu.Unlock()
		s.set(domain.Status{State: domain.StateUnlinked, Reason: wiretext.Fit(err.Error(), 200)})
		return nil
	}
	s.pairedAt = s.now()
	// Connected may already have landed; otherwise the device is paired and
	// on its way up, and a second link is refused from here on.
	if s.status.State == domain.StateConnected {
		s.mu.Unlock()
		return nil
	}
	s.mu.Unlock()
	s.set(domain.Status{State: domain.StateConnecting, Phone: paired.Phone, Name: paired.Name})
	return nil
}

// Unlink logs the device out and deletes its keys. A host with none answers
// the same.
func (s *Service) Unlink(ctx context.Context) error {
	if err := s.device.Logout(ctx); err != nil {
		s.logger.Warn("whatsapp: logging the device out failed; its keys are deleted anyway", slog.Any("error", err))
	}
	// What the number received and the control plane has not acked belongs to
	// the number being unlinked: kept, it would reach whichever number is
	// linked on this host next.
	if err := s.outbox.Clear(ctx); err != nil {
		s.logger.Warn("whatsapp: the outbox could not be emptied", slog.Any("error", err))
	}
	if s.kept != nil {
		if err := s.kept.ClearKept(ctx); err != nil {
			s.logger.Warn("whatsapp: the kept voice notes and images could not be forgotten", slog.Any("error", err))
		}
	}
	s.mu.Lock()
	s.inFlight = map[string]time.Time{}
	s.chats = nil
	s.mu.Unlock()
	s.set(domain.Status{State: domain.StateUnlinked, Reason: "unlinked from Oppenheimer"})
	return nil
}

// Send sends a text message as the paired number, inside the host's budget,
// quoting the message it replies to when there is one. A quoted reply spends
// the budget exactly as a plain message does.
func (s *Service) Send(ctx context.Context, chatID, text string, quote *domain.Quote) (string, time.Time, error) {
	return s.spend(func() (string, time.Time, error) { return s.device.Send(ctx, chatID, text, quote) })
}

// SendVoice sends a voice note as the paired number, inside the same budget
// a text spends: one note is one message to WhatsApp. Audio that is not a
// voice note WhatsApp plays is refused before it spends anything (WA_006,
// WA_008); an upload or a send WhatsApp refuses is WA_003, as a text's is.
func (s *Service) SendVoice(ctx context.Context, chatID string, audio []byte, seconds int) (string, time.Time, error) {
	if s.Status().State != domain.StateConnected {
		return "", time.Time{}, domain.ErrNotConnected
	}
	if err := domain.CheckVoiceOut(audio, seconds); err != nil {
		return "", time.Time{}, err
	}
	return s.spend(func() (string, time.Time, error) { return s.device.SendVoice(ctx, chatID, audio, seconds) })
}

// React reacts to a message as the paired number, inside the same budget a
// text spends: WhatsApp counts a reaction as a message the number sent.
func (s *Service) React(ctx context.Context, chatID, messageID, senderID, emoji string) (string, time.Time, error) {
	return s.spend(func() (string, time.Time, error) {
		return s.device.React(ctx, chatID, messageID, senderID, emoji)
	})
}

// spend runs one send inside the host's budget: refused while the device is
// not connected or the budget is spent, refunded when WhatsApp refuses it,
// and pausing every send after WhatsApp's 429.
func (s *Service) spend(send func() (string, time.Time, error)) (string, time.Time, error) {
	if s.Status().State != domain.StateConnected {
		return "", time.Time{}, domain.ErrNotConnected
	}
	at := s.now()
	if !s.budget.Take(at) {
		return "", time.Time{}, domain.ErrBudgetExceeded.WithDetail(
			"at most %d a minute and %d a day", domain.SendsPerMinute, domain.SendsPerDay)
	}
	id, sentAt, err := send()
	if err != nil {
		s.budget.Refund(at)
		if errors.Is(err, domain.ErrRateLimited) {
			s.budget.PauseUntil(s.now().Add(domain.RateLimitPause))
		}
		return "", time.Time{}, domain.ErrSendRefused.WithDetail("%v", err)
	}
	return id, sentAt.UTC(), nil
}

// Media fetches a voice note (for the control plane to transcribe) or an
// image (for a bot to see) the number received: one it still keeps
// (domain.MediaKept), no larger than its kind downloads, fitted to one frame
// as its kind fits (KeptKind.Fit: an image is scaled down). Fetching spends
// no send budget: it is a download from WhatsApp's media servers, which the
// phone itself makes for every one.
func (s *Service) Media(ctx context.Context, kind domain.KeptKind, chatID, id string) ([]byte, string, error) {
	if s.Status().State != domain.StateConnected {
		return nil, "", domain.ErrNotConnected
	}
	if s.kept == nil {
		return nil, "", domain.ErrNoMedia
	}
	media, ok, err := s.kept.Find(ctx, kind, chatID, id)
	if err != nil {
		return nil, "", domain.ErrNoMedia.WithDetail("the kept %s could not be read: %v", kind, err)
	}
	if !ok {
		return nil, "", domain.ErrNoMedia.WithDetail("no %s kept for %s; they are kept %s", kind, id, domain.MediaKept)
	}
	if media.TooLarge() {
		return nil, "", domain.ErrMediaTooLarge.WithDetail("%d bytes, at most %d", media.Size, kind.DownloadMax())
	}
	data, mimetype, err := s.device.Download(ctx, kind, media.Ref, kind.DownloadMax())
	if err != nil {
		return nil, "", domain.ErrMediaDownload.WithDetail("%v", err)
	}
	fitted, mimetype, err := kind.Fit(data, mimetype)
	if err != nil {
		return nil, "", domain.ErrMediaTooLarge.WithDetail("%d bytes: %v", len(data), err)
	}
	return fitted, mimetype, nil
}

// Ack forgets what the control plane stored.
func (s *Service) Ack(ctx context.Context, keys []string) {
	if err := s.outbox.Ack(ctx, keys); err != nil {
		s.logger.Warn("whatsapp: an ack could not be recorded; those messages are sent again", slog.Any("error", err))
		return
	}
	s.mu.Lock()
	for _, key := range keys {
		delete(s.inFlight, key)
	}
	s.mu.Unlock()
}

// Flush offers the link everything waiting that it does not hold unacked, in
// batches of BatchMax under domain.BatchMaxBytes, until the link refuses one.
func (s *Service) Flush(ctx context.Context) {
	s.flushing.Lock()
	defer s.flushing.Unlock()
	s.mu.Lock()
	publisher, opened := s.publisher, s.opened
	s.mu.Unlock()
	if publisher == nil || !opened {
		return
	}
	pending, err := s.outbox.Pending(ctx, pendingRead)
	if err != nil {
		s.logger.Warn("whatsapp: the outbox could not be read", slog.Any("error", err))
		return
	}
	now := s.now()
	s.mu.Lock()
	due := pending[:0]
	for _, m := range pending {
		if at, ok := s.inFlight[m.Key]; ok && now.Sub(at) < ackTimeout {
			continue
		}
		due = append(due, m)
	}
	s.mu.Unlock()
	for _, batch := range domain.Batches(due, BatchMax, domain.BatchMaxBytes) {
		if !publisher.Messages(batch) {
			return
		}
		s.mu.Lock()
		for _, m := range batch {
			s.inFlight[m.Key] = now
		}
		s.mu.Unlock()
	}
}

// Events

// Received keeps a message the domain admits and offers it to the link.
func (s *Service) Received(r domain.Received) {
	s.mu.Lock()
	pairedAt := s.pairedAt
	s.mu.Unlock()
	message, ok := domain.Admit(r, s.now(), pairedAt)
	if !ok {
		return
	}
	ctx := context.Background()
	if r.Kept != nil && s.kept != nil {
		// Kept before the message goes out, so an ask for it never finds nothing.
		if err := s.kept.Keep(ctx, message.ChatID, message.ID, *r.Kept); err != nil {
			s.logger.Warn("whatsapp: a voice note or image could not be kept; bots will not have it",
				slog.String("kind", string(r.Kept.Kind)), slog.Any("error", err))
			message.VoiceSeconds = 0
		}
	}
	if err := s.outbox.Put(ctx, message); err != nil {
		s.logger.Error("whatsapp: a message could not be kept; it is lost", slog.Any("error", err))
		return
	}
	s.Flush(ctx)
}

// Chats keeps the device's chats and hands them to the link. A list lost to a
// link that is down goes with the next LinkUp.
func (s *Service) Chats(chats []domain.KnownChat) {
	s.mu.Lock()
	s.chats = chats
	s.mu.Unlock()
	s.publishChats()
}

func (s *Service) publishChats() {
	s.mu.Lock()
	publisher, chats := s.publisher, s.chats
	s.mu.Unlock()
	if publisher == nil {
		return
	}
	for _, batch := range domain.ChatBatches(chats) {
		publisher.Chats(batch)
	}
}

// Identities keeps the numbers that moved to another phone and hands them to
// the link. A list lost to a link that is down goes with the next LinkUp.
func (s *Service) Identities(changes []domain.IdentityChange) {
	s.mu.Lock()
	s.identities = changes
	s.mu.Unlock()
	s.publishIdentities()
}

func (s *Service) publishIdentities() {
	s.mu.Lock()
	publisher, changes := s.publisher, s.identities
	s.mu.Unlock()
	if publisher == nil || changes == nil {
		return
	}
	publisher.Identities(changes)
}

// Connected is the device online.
func (s *Service) Connected(phone, name string) {
	s.set(domain.Status{State: domain.StateConnected, Phone: phone, Name: name})
}

// Disconnected is the device offline; it reconnects on its own.
func (s *Service) Disconnected() {
	s.mu.Lock()
	current := s.status
	s.mu.Unlock()
	if current.State != domain.StateConnected {
		return
	}
	current.State = domain.StateConnecting
	s.set(current)
}

// LoggedOut is the phone removing the device, or WhatsApp logging it out:
// its keys are gone, and it is not retried.
func (s *Service) LoggedOut(reason string) {
	s.mu.Lock()
	s.chats = nil
	s.mu.Unlock()
	s.set(domain.Status{State: domain.StateLoggedOut, Reason: wiretext.Fit(reason, 200)})
}

func (s *Service) set(status domain.Status) {
	s.mu.Lock()
	s.status = status
	s.mu.Unlock()
	s.publish()
}

func (s *Service) publish() {
	s.mu.Lock()
	publisher, status := s.publisher, s.status
	s.mu.Unlock()
	if publisher != nil {
		publisher.State(status)
	}
}
