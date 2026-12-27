// Package state persists the session map (app.Store): which tmux session
// belongs to which worktree, branch and repository.
//
// One process changes the sessions at a time (layout.SessionsLock), but a
// runner of an earlier version does not know to, so two can hold the map at
// once after an update or a rollback. Each holds the copy it loaded, so a save
// merges rather than overwrites: under a lock across processes, it reads the
// file and writes over it only the sessions this process changed since it last
// loaded or saved them. Another process's sessions, and its changes to sessions
// this one only holds a stale copy of, are kept; so is a close another process
// made, over this one's change to the same session.
//
// A map that does not parse is moved aside, whole, before anything is written
// in its place: it is the only record of the sessions it held.
package state

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

var _ app.Store = (*Store)(nil)

// FileName is the map's name inside the runner's state directory.
const FileName = "sessions.json"

// lockName is the lock file beside the map, held across a save's read and
// write.
const lockName = "." + FileName + ".lock"

// damagedInfix is what the name of a map set aside has between the map's own
// and when it was: `sessions.json.damaged-20261224T093000.000000000Z`.
const damagedInfix = ".damaged-"

// errDamaged is a map that does not parse.
var errDamaged = errors.New("the session map is damaged")

// Store reads and writes the map.
type Store struct {
	path string
	mu   sync.Mutex
	// seen is each session as this process last loaded or saved it,
	// encoded: a session the next save hands over unchanged from it is one
	// this process did not touch, and the file's copy of it stands.
	seen map[string][]byte
}

// New builds a store under dir.
func New(dir string) *Store {
	return &Store{path: filepath.Join(dir, FileName), seen: map[string][]byte{}}
}

// Path is the file's location.
func (s *Store) Path() string { return s.path }

// Load returns an empty map on a host that has never opened a session, and
// for a damaged one, which it sets aside: a damaged map must not stop a
// runner, as tmux still holds the sessions.
func (s *Store) Load() ([]domain.Session, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sessions, err := s.read()
	if errors.Is(err, errDamaged) {
		sessions, err = s.loadDamaged()
	}
	if err != nil {
		return nil, err
	}
	for _, session := range sessions {
		s.seen[session.ID] = encode(session)
	}
	return sessions, nil
}

// loadDamaged is Load's answer to a damaged map: under the lock, since another
// process may be writing a good one, it reads again and sets aside what is
// still damaged. A map it cannot set aside loads as empty too; Save is what
// refuses to write over it.
func (s *Store) loadDamaged() ([]domain.Session, error) {
	release, err := s.lock()
	if err != nil {
		slog.Error("the session map is damaged and could not be set aside",
			slog.String("path", s.path), slog.Any("error", err))
		return nil, nil
	}
	defer release()
	sessions, err := s.readOrSetAside()
	if errors.Is(err, errDamaged) {
		return nil, nil
	}
	return sessions, err
}

func (s *Store) lock() (release func(), err error) {
	return filelock.Acquire(context.Background(), filepath.Join(filepath.Dir(s.path), lockName))
}

// readOrSetAside is read, with a damaged map moved out of the way and read as
// none; errDamaged when it could not be moved. The caller holds the lock.
func (s *Store) readOrSetAside() ([]domain.Session, error) {
	sessions, err := s.read()
	if !errors.Is(err, errDamaged) {
		return sessions, err
	}
	aside := s.path + damagedInfix + time.Now().UTC().Format("20060102T150405.000000000Z")
	if renameErr := os.Rename(s.path, aside); renameErr != nil {
		slog.Error("the session map is damaged and could not be set aside",
			slog.String("path", s.path), slog.Any("error", renameErr))
		return nil, fmt.Errorf("%w: %w", err, renameErr)
	}
	slog.Warn("the session map was damaged; it was set aside and a new one started",
		slog.String("kept", aside), slog.Any("error", err))
	return nil, nil
}

// read is the file's map; nil for none, errDamaged for one that does not
// parse.
func (s *Store) read() ([]domain.Session, error) {
	raw, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var sessions []domain.Session
	if err := json.Unmarshal(raw, &sessions); err != nil {
		return nil, fmt.Errorf("%w: %w", errDamaged, err)
	}
	return sessions, nil
}

// Save writes the sessions this process changed into the map, atomically,
// 0600, keeping every other session the file holds as it is there.
func (s *Store) Save(sessions []domain.Session) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	release, err := s.lock()
	if err != nil {
		return err
	}
	defer release()

	onDisk, err := s.readOrSetAside()
	if err != nil {
		return err
	}
	merged, written := merge(s.seen, onDisk, sessions)
	if err := s.write(merged); err != nil {
		return err
	}
	maps.Copy(s.seen, written)
	return nil
}

// merge is what a save writes: the file's sessions, with this process's
// own over them. Mine is one this process changed since it last saw it
// (seen); a session it hands over as it saw it is the file's to keep, and
// so is one another process closed since, which this one would write back
// open. A create this process saw unfinished and no longer hands over is one
// it gave up, and goes; nothing else leaves the map. written is what this
// process wrote, by id, for its next seen.
func merge(seen map[string][]byte, onDisk, mine []domain.Session) (merged []domain.Session, written map[string][]byte) {
	merged = slices.Clone(onDisk)
	merged = slices.DeleteFunc(merged, func(session domain.Session) bool {
		return session.State == domain.StateCreating && seen[session.ID] != nil &&
			!slices.ContainsFunc(mine, func(m domain.Session) bool { return m.ID == session.ID })
	})
	at := make(map[string]int, len(merged))
	for i, session := range merged {
		at[session.ID] = i
	}
	written = map[string][]byte{}
	for _, session := range mine {
		encoded := encode(session)
		i, there := at[session.ID]
		switch {
		case !there && session.State == domain.StateCreating && bytes.Equal(seen[session.ID], encoded):
			// The process making it gave it up since.
			continue
		case !there:
			at[session.ID] = len(merged)
			merged = append(merged, session)
		case bytes.Equal(seen[session.ID], encoded):
			continue
		case closedElsewhere(merged[i], seen[session.ID], session):
			continue
		default:
			merged[i] = session
		}
		written[session.ID] = encoded
	}
	return merged, written
}

func (s *Store) write(sessions []domain.Session) error {
	raw, err := json.MarshalIndent(sessions, "", "  ")
	if err != nil {
		return err
	}
	return atomicfile.Write(s.path, append(raw, '\n'), 0o600)
}

// closedElsewhere reports a session another process closed since this one
// last saw it, which this one, holding it live, would write back open: the
// daemon marking stopped a session `runner sessions close` ended. A close is
// final, so the file's copy stands. A session this process closed and
// started again itself is not one.
func closedElsewhere(onDisk domain.Session, seen []byte, mine domain.Session) bool {
	return onDisk.State == domain.StateClosed && mine.State != domain.StateClosed &&
		!bytes.Equal(encode(onDisk), seen)
}

func encode(session domain.Session) []byte {
	raw, _ := json.Marshal(session)
	return raw
}
