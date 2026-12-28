package whatsmeow

import (
	"context"
	"errors"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

func (d *Device) box() (*Outbox, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.outbox == nil {
		return nil, errors.New("whatsapp store not open")
	}
	return d.outbox, nil
}

// Put keeps a message for the control plane.
func (d *Device) Put(ctx context.Context, message domain.Inbound) error {
	box, err := d.box()
	if err != nil {
		return err
	}
	return box.Put(ctx, message)
}

// Pending is what waits for the control plane, oldest first.
func (d *Device) Pending(ctx context.Context, limit int) ([]domain.Inbound, error) {
	box, err := d.box()
	if err != nil {
		return nil, err
	}
	return box.Pending(ctx, limit)
}

// Ack forgets what the control plane stored.
func (d *Device) Ack(ctx context.Context, keys []string) error {
	box, err := d.box()
	if err != nil {
		return err
	}
	return box.Ack(ctx, keys)
}

// Clear forgets everything waiting for the control plane.
func (d *Device) Clear(ctx context.Context) error {
	box, err := d.box()
	if err != nil {
		return err
	}
	return box.Clear(ctx)
}

func (d *Device) keptStore() (*Kept, error) {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.kept == nil {
		return nil, errors.New("whatsapp store not open")
	}
	return d.kept, nil
}

// Keep keeps what fetching a voice note or an image takes.
func (d *Device) Keep(ctx context.Context, chatID, id string, media domain.Kept) error {
	kept, err := d.keptStore()
	if err != nil {
		return err
	}
	return kept.Keep(ctx, chatID, id, media)
}

// Find is a kept voice note or image.
func (d *Device) Find(ctx context.Context, kind domain.KeptKind, chatID, id string) (domain.Kept, bool, error) {
	kept, err := d.keptStore()
	if err != nil {
		return domain.Kept{}, false, err
	}
	return kept.Find(ctx, kind, chatID, id)
}

// ClearKept forgets every kept voice note and image.
func (d *Device) ClearKept(ctx context.Context) error {
	kept, err := d.keptStore()
	if err != nil {
		return err
	}
	return kept.ClearKept(ctx)
}
