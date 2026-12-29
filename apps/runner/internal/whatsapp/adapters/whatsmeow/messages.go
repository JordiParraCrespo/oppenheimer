package whatsmeow

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"go.mau.fi/whatsmeow"
	"go.mau.fi/whatsmeow/types"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

// Send sends a text message, quoting the message it replies to when there is
// one.
func (d *Device) Send(ctx context.Context, chatID, text string, quote *domain.Quote) (string, time.Time, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return "", time.Time{}, domain.ErrNotConnected
	}
	to, err := types.ParseJID(chatID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp chat: %w", err)
	}
	resp, err := client.SendMessage(ctx, to, outgoing(text, quote))
	if err != nil {
		return "", time.Time{}, rateLimited(err)
	}
	return resp.ID, resp.Timestamp, nil
}

// SendVoice uploads a voice note to WhatsApp's media servers, encrypted
// there as every attachment is, then sends the message that points at it as
// push-to-talk, so the phone draws a playable voice note. The audio is only
// ever in memory: nothing is written to the host's disk.
func (d *Device) SendVoice(ctx context.Context, chatID string, audio []byte, seconds int) (string, time.Time, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return "", time.Time{}, domain.ErrNotConnected
	}
	to, err := types.ParseJID(chatID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp chat: %w", err)
	}
	uploaded, err := client.Upload(ctx, audio, whatsmeow.MediaAudio)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("the upload failed: %w", rateLimited(err))
	}
	resp, err := client.SendMessage(ctx, to, outgoingVoice(uploaded, seconds, domain.VoiceWaveform(audio), time.Now()))
	if err != nil {
		return "", time.Time{}, rateLimited(err)
	}
	return resp.ID, resp.Timestamp, nil
}

// React puts emoji under a message in a chat, as the paired number, or
// takes the number's reaction back when emoji is empty. WhatsApp keeps one
// reaction per person on a message, so a new one replaces the last.
func (d *Device) React(ctx context.Context, chatID, messageID, senderID, emoji string) (string, time.Time, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return "", time.Time{}, domain.ErrNotConnected
	}
	chat, err := types.ParseJID(chatID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp chat: %w", err)
	}
	sender, err := types.ParseJID(senderID)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("not a WhatsApp sender: %w", err)
	}
	resp, err := client.SendMessage(ctx, chat, client.BuildReaction(chat, sender, messageID, emoji))
	if err != nil {
		return "", time.Time{}, rateLimited(err)
	}
	return resp.ID, resp.Timestamp, nil
}

// rateLimited marks WhatsApp's 429 as domain.ErrRateLimited, which pauses the
// host's sends.
func rateLimited(err error) error {
	if errors.Is(err, whatsmeow.ErrIQRateOverLimit) || strings.Contains(err.Error(), "rate-overlimit") {
		return fmt.Errorf("%w: %w", domain.ErrRateLimited, err)
	}
	return err
}

// Download fetches a voice note or an image from WhatsApp's media servers
// and decrypts it, from the serialized message ref holds. One WhatsApp says
// is past max is refused before anything is downloaded.
func (d *Device) Download(ctx context.Context, kind domain.KeptKind, ref []byte, max int) ([]byte, string, error) {
	client := d.current()
	if client == nil || !client.IsLoggedIn() {
		return nil, "", domain.ErrNotConnected
	}
	media, mimetype, length, err := downloadableOf(kind, ref)
	if err != nil {
		return nil, "", err
	}
	if length > uint64(max) { //nolint:gosec // max is a positive constant
		return nil, "", fmt.Errorf("%d bytes, at most %d", length, max)
	}
	data, err := client.Download(ctx, media)
	if err != nil {
		return nil, "", err
	}
	return data, mimetype, nil
}
