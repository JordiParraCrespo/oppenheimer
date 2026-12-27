// Package state persists the sessions of this host (app.Store): which tmux
// session belongs to which worktree, branch and repository.
//
// Each session is a file of its own, `sessions/<id>.json`, so a change writes
// one small file and a damaged file costs one session at most. A runner that
// starts on one moves it aside, whole; one that holds the session already
// writes it again.
//
// One process changes the sessions at a time (layout.SessionsLock), so a save
// writes what that process holds and merges with nobody. Others read, and the
// first to find something to put right (an older runner's list, a damaged
// file) does it under this package's own lock.
//
// The list earlier versions kept, `sessions.json`, is still written: list.go.
package state

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/filelock"
)

var _ app.Store = (*Store)(nil)

const (
	// folderName holds the sessions' files, inside the runner's state folder.
	folderName = "sessions"
	fileSuffix = ".json"
	// lockName is the lock file held across a save, and across putting right
	// what a load found. An older runner takes the same one to write its list.
	lockName = "." + ListName + ".lock"

	// recordVersion is the shape of a session's file. A runner leaves a file
	// of a later one alone: it cannot say what it would lose.
	recordVersion = 1

	// earlierBoot stands for a boot that is over and whose id nobody noted.
	earlierBoot = "earlier"
)

var (
	errDamaged = errors.New("the file is damaged")
	errNewer   = errors.New("the file was written by a newer runner")
)

// record is a session's file.
type record struct {
	Version int `json:"version"`
	// Boot is the boot of this machine the session was saved in.
	Boot    string         `json:"boot,omitempty"`
	Session domain.Session `json:"session"`
}

// Options configure a Store.
type Options struct {
	// Dir is the runner's state folder.
	Dir string
	// BootID names the machine's current boot, "" where it does not say: no
	// session is then taken for one a reboot ended.
	BootID string
	// BootTime is when that boot began, for the list of an older runner,
	// which names no boot.
	BootTime func() (at time.Time, ok bool)
}

// Store reads and writes the sessions' files.
type Store struct {
	opts Options
	mu   sync.Mutex
	// seen is each session as this process last loaded or saved it, encoded:
	// a save writes only what differs from it, and tries again what an
	// earlier one could not write.
	seen map[string][]byte
	// creating are the sessions whose file holds an unfinished create, as far
	// as this process knows. It is kept apart from seen, which a save that
	// failed after writing the file does not move.
	creating map[string]bool
}

// New builds a store.
func New(opts Options) *Store {
	return &Store{opts: opts, seen: map[string][]byte{}, creating: map[string]bool{}}
}

func (s *Store) folder() string { return filepath.Join(s.opts.Dir, folderName) }

func (s *Store) path(id string) string { return filepath.Join(s.folder(), fileName(id)) }

// fileName is the name of a session's file; an id is never a path.
func fileName(id string) string { return url.PathEscape(id) + fileSuffix }

// Load returns no session on a host that has never opened one. A damaged file
// is set aside rather than reported: it must not stop a runner, as tmux still
// holds the sessions.
func (s *Store) Load() ([]app.StoredSession, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	found, err := s.scan()
	if err != nil {
		return nil, err
	}
	if !found.settled() {
		if found, err = s.settleLocked(found); err != nil {
			return nil, err
		}
	}
	stored := make([]app.StoredSession, 0, len(found.records))
	for _, id := range slices.Sorted(maps.Keys(found.records)) {
		r := found.records[id]
		s.seen[id] = encode(r.Session)
		s.noteCreating(r.Session)
		stored = append(stored, app.StoredSession{Session: r.Session, Rebooted: s.rebootedSince(r)})
	}
	return stored, nil
}

// rebootedSince reports whether the machine started again after r was saved.
// Either boot unknown is no.
func (s *Store) rebootedSince(r record) bool {
	return s.opts.BootID != "" && r.Boot != "" && r.Boot != s.opts.BootID
}

// Save writes the sessions that changed since this process last loaded or
// saved them, and removes the file of a create it gave up. No other session's
// file is touched, one missing from sessions included.
func (s *Store) Save(sessions []domain.Session) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	release, err := s.lock()
	if err != nil {
		return err
	}
	defer release()

	list, err := s.readList()
	if err != nil || list.older() {
		found, err := s.scan()
		if err != nil {
			return err
		}
		found, repairs := s.settle(found)
		if err := s.repair(found, repairs); err != nil {
			return err
		}
		list = found.list
	}

	changed, held := map[string][]byte{}, map[string]bool{}
	for _, session := range sessions {
		held[session.ID] = true
		encoded := encode(session)
		if bytes.Equal(s.seen[session.ID], encoded) {
			continue
		}
		if err := s.write(record{Boot: s.opts.BootID, Session: session}); err != nil {
			return err
		}
		s.noteCreating(session)
		changed[session.ID] = encoded
	}
	var givenUp []string
	for id := range s.creating {
		if !held[id] {
			if err := s.remove(id); err != nil {
				return err
			}
			givenUp = append(givenUp, id)
		}
	}
	if len(changed) == 0 && len(givenUp) == 0 {
		return nil
	}
	if err := s.writeList(list.with(sessions, givenUp)); err != nil {
		return err
	}
	maps.Copy(s.seen, changed)
	for _, id := range givenUp {
		delete(s.seen, id)
		delete(s.creating, id)
	}
	return nil
}

func (s *Store) noteCreating(session domain.Session) {
	if session.State == domain.StateCreating {
		s.creating[session.ID] = true
	} else {
		delete(s.creating, session.ID)
	}
}

// found is what is on disk.
type found struct {
	records map[string]record
	// damaged are the names of the files that could not be read as a session.
	damaged []string
	// left are the names of the files nothing may touch: they could not be
	// opened, or a newer runner wrote them.
	left []string
	list list
	// listErr is errDamaged for a list that does not parse.
	listErr error
}

// settled reports whether the disk can be left as it is: every file reads, and
// the list says what they do. One that differs is a save cut short, whose list
// a rolled back runner would believe, or one another process is at this moment.
func (f found) settled() bool {
	if len(f.damaged) > 0 || f.listErr != nil || f.list.older() || len(f.missing()) > 0 {
		return false
	}
	listed := map[string][]byte{}
	for _, session := range f.list {
		listed[session.ID] = encode(session.Session)
	}
	for id, r := range f.records {
		if !bytes.Equal(listed[id], encode(r.Session)) {
			return false
		}
	}
	return true
}

// missing are the list's sessions that no file holds.
func (f found) missing() list {
	return slices.DeleteFunc(slices.Clone(f.list), func(session listed) bool {
		_, there := f.records[session.ID]
		return there || slices.Contains(f.left, fileName(session.ID))
	})
}

// scan reads every file and the list, and changes nothing.
func (s *Store) scan() (found, error) {
	f := found{records: map[string]record{}}
	if f.list, f.listErr = s.readList(); f.listErr != nil && !errors.Is(f.listErr, errDamaged) {
		return found{}, f.listErr
	}
	entries, err := os.ReadDir(s.folder())
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return found{}, err
	}
	for _, entry := range entries {
		name := entry.Name()
		// A dotfile is a write that did not finish.
		if strings.HasPrefix(name, ".") || !strings.HasSuffix(name, fileSuffix) {
			continue
		}
		r, err := s.read(name)
		switch {
		case err == nil:
			f.records[r.Session.ID] = r
		case errors.Is(err, errDamaged):
			f.damaged = append(f.damaged, name)
		case errors.Is(err, fs.ErrNotExist):
			// Removed since the folder was listed.
		default:
			// One session is left out; the others, and the runner, go on.
			f.left = append(f.left, name)
			warn("a file could not be read, and is left as it is", filepath.Join(s.folder(), name), err)
		}
	}
	return f, nil
}

func (s *Store) read(name string) (record, error) {
	raw, err := os.ReadFile(filepath.Join(s.folder(), name)) //nolint:gosec // a name read off the runner's own folder
	if err != nil {
		return record{}, err
	}
	var version struct {
		Version int `json:"version"`
	}
	if err := json.Unmarshal(raw, &version); err != nil {
		return record{}, fmt.Errorf("%w: %w", errDamaged, err)
	}
	if version.Version > recordVersion {
		return record{}, errNewer
	}
	var r record
	if err := json.Unmarshal(raw, &r); err != nil {
		return record{}, fmt.Errorf("%w: %w", errDamaged, err)
	}
	if r.Version < 1 || r.Session.ID == "" || fileName(r.Session.ID) != name {
		return record{}, fmt.Errorf("%w: it is not the session its name says", errDamaged)
	}
	return r, nil
}

// settleLocked is settle for a load, under the lock and on what is there once
// it has it: another process may have put it right meanwhile. A load that
// cannot write still answers with what should be there.
func (s *Store) settleLocked(asRead found) (found, error) {
	release, err := s.lock()
	if err != nil {
		warn("they need putting right, and could not be locked", s.opts.Dir, err)
		settled, _ := s.settle(asRead)
		return settled, nil
	}
	defer release()
	again, err := s.scan()
	if err != nil {
		return found{}, err
	}
	settled, repairs := s.settle(again)
	if err := s.repair(settled, repairs); err != nil {
		warn("they could not be put right", s.opts.Dir, err)
	}
	return settled, nil
}

// repairs is what makes the disk hold what settle found right.
type repairs struct {
	// aside are the damaged files, moved before anything is written.
	aside  []string
	write  []record
	remove []string
}

// settle is what the sessions on disk should be, given what scan found: a
// session whose file is damaged or gone is the list's copy of it, and an older
// runner's list is taken in (takeIn). It changes nothing on disk.
func (s *Store) settle(f found) (found, repairs) {
	if f.settled() {
		return f, repairs{}
	}
	var todo repairs
	records := maps.Clone(f.records)
	if f.listErr != nil {
		todo.aside = append(todo.aside, s.listPath())
	}
	for _, name := range f.damaged {
		todo.aside = append(todo.aside, filepath.Join(s.folder(), name))
	}
	if f.list.older() {
		todo.write, todo.remove = f.list.takeIn(f, s.listBoot())
	} else {
		for _, session := range f.missing() {
			// A create with no file is one given up as the runner died.
			if session.State != domain.StateCreating || slices.Contains(f.damaged, fileName(session.ID)) {
				// Its boot went with the file: the list's is the closest to it.
				todo.write = append(todo.write, record{Boot: s.listBoot(), Session: session.Session})
			}
		}
	}
	for _, r := range todo.write {
		records[r.Session.ID] = r
	}
	for _, id := range todo.remove {
		delete(records, id)
	}
	all := make([]domain.Session, 0, len(records))
	for _, r := range records {
		all = append(all, r.Session)
	}
	// What the list has of a file that was left alone is kept, as this
	// runner's: a list with any older entry is taken in again at every save.
	for _, session := range f.list {
		if slices.Contains(f.left, fileName(session.ID)) {
			all = append(all, session.Session)
		}
	}
	return found{records: records, left: f.left, list: list(nil).with(all, nil)}, todo
}

// repair writes what settle decided. The caller holds the lock.
func (s *Store) repair(f found, todo repairs) error {
	for _, path := range todo.aside {
		kept, err := atomicfile.SetAside(path)
		if err != nil {
			return fmt.Errorf("set a damaged file aside: %w", err)
		}
		warn("a damaged file was set aside as "+filepath.Base(kept), path, errDamaged)
	}
	for _, r := range todo.write {
		if err := s.write(r); err != nil {
			return err
		}
	}
	for _, id := range todo.remove {
		if err := s.remove(id); err != nil {
			return err
		}
	}
	return s.writeList(f.list)
}

// write replaces a session's file, atomically, 0600.
func (s *Store) write(r record) error {
	r.Version = recordVersion
	raw, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(s.folder(), 0o700); err != nil {
		return err
	}
	return atomicfile.Write(s.path(r.Session.ID), append(raw, '\n'), 0o600)
}

func (s *Store) remove(id string) error {
	if err := os.Remove(s.path(id)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

func (s *Store) lock() (release func(), err error) {
	return filelock.Acquire(context.Background(), filepath.Join(s.opts.Dir, lockName))
}

func warn(problem, path string, err error) {
	slog.Warn("the sessions on disk", slog.String("problem", problem), slog.String("path", path), slog.Any("error", err))
}

func encode(session domain.Session) []byte {
	raw, _ := json.Marshal(session)
	return raw
}
