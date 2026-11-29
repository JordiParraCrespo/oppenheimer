package whatsmeow

import (
	"context"
	"database/sql"
	"fmt"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/whatsapp/domain"
)

const identitySchema = `CREATE TABLE IF NOT EXISTS opp_whatsapp_identity (
	phone TEXT PRIMARY KEY,
	at    INTEGER NOT NULL
)`

// identities keeps, on the store's file, the last time each number's
// WhatsApp moved to another phone, for the newest domain.IdentitiesKept
// numbers: a restart forgets none, so a change heard while the link was
// down still reaches the control plane.
type identities struct{ db *sql.DB }

func newIdentities(ctx context.Context, db *sql.DB) (*identities, error) {
	if _, err := db.ExecContext(ctx, identitySchema); err != nil {
		return nil, fmt.Errorf("whatsapp identities: %w", err)
	}
	return &identities{db: db}, nil
}

// record keeps a change, the later of it and the one already kept for its
// number, and forgets the oldest past domain.IdentitiesKept.
func (s *identities) record(ctx context.Context, phone string, at time.Time) error {
	if _, err := s.db.ExecContext(ctx,
		`INSERT INTO opp_whatsapp_identity (phone, at) VALUES (?, ?)
		 ON CONFLICT(phone) DO UPDATE SET at = MAX(at, excluded.at)`,
		phone, at.UnixMilli()); err != nil {
		return fmt.Errorf("whatsapp identities: %w", err)
	}
	if _, err := s.db.ExecContext(ctx,
		`DELETE FROM opp_whatsapp_identity WHERE phone IN
		 (SELECT phone FROM opp_whatsapp_identity ORDER BY at DESC LIMIT -1 OFFSET ?)`,
		domain.IdentitiesKept); err != nil {
		return fmt.Errorf("whatsapp identities: %w", err)
	}
	return nil
}

// list is every kept change, newest first.
func (s *identities) list(ctx context.Context) ([]domain.IdentityChange, error) {
	rows, err := s.db.QueryContext(ctx,
		`SELECT phone, at FROM opp_whatsapp_identity ORDER BY at DESC LIMIT ?`, domain.IdentitiesKept)
	if err != nil {
		return nil, fmt.Errorf("whatsapp identities: %w", err)
	}
	defer func() { _ = rows.Close() }()
	var changes []domain.IdentityChange
	for rows.Next() {
		var phone string
		var at int64
		if err := rows.Scan(&phone, &at); err != nil {
			return nil, fmt.Errorf("whatsapp identities: %w", err)
		}
		changes = append(changes, domain.IdentityChange{Phone: phone, At: time.UnixMilli(at).UTC()})
	}
	return changes, rows.Err()
}
