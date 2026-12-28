package state

import (
	"cmp"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

// The list is every session in one file, `sessions.json`, which is all that
// earlier versions keep. It is written beside the sessions' own files so that
// a runner rolled back to one of those finds its sessions, and what that one
// then writes is taken in when a later runner starts again (takeIn). Once no
// rollback can reach such a version, writing it goes, and later this file.

// ListName is the list's name inside the runner's state folder.
const ListName = "sessions.json"

// listed is a session in the list. An older runner reads the list into the
// fields it knows and writes it back whole, so a list it wrote has no OwnFile.
type listed struct {
	domain.Session
	OwnFile bool `json:"ownFile"`
}

type list []listed

// older reports whether an earlier version wrote the list last, so that it
// says more than the sessions' files do.
func (l list) older() bool {
	return slices.ContainsFunc(l, func(s listed) bool { return !s.OwnFile })
}

// with is the list with sessions as they are now, and without givenUp.
func (l list) with(sessions []domain.Session, givenUp []string) list {
	now := map[string]listed{}
	for _, session := range l {
		now[session.ID] = session
	}
	for _, id := range givenUp {
		delete(now, id)
	}
	for _, session := range sessions {
		now[session.ID] = listed{Session: session, OwnFile: true}
	}
	out := make(list, 0, len(now))
	for _, session := range now {
		out = append(out, session)
	}
	slices.SortFunc(out, func(a, b listed) int { return cmp.Compare(a.ID, b.ID) })
	return out
}

func (s *Store) listPath() string { return filepath.Join(s.opts.Dir, ListName) }

// readList is empty for no list, and errDamaged for one that does not parse.
func (s *Store) readList() (list, error) {
	raw, err := os.ReadFile(s.listPath())
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var l list
	if err := json.Unmarshal(raw, &l); err != nil {
		return nil, fmt.Errorf("%w: %w", errDamaged, err)
	}
	return l, nil
}

// writeList is not flushed to disk: the sessions' files are, and a list a
// power cut emptied is written again from them.
func (s *Store) writeList(l list) error {
	raw, err := json.MarshalIndent(l, "", "  ")
	if err != nil {
		return err
	}
	return atomicfile.WriteUnflushed(s.listPath(), append(raw, '\n'), 0o600)
}

// takeIn is what makes the sessions' files say what an older runner's list
// does. The list started from every session there was, so a create it no
// longer has is one that runner gave up; nothing else is ever dropped from it.
func (l list) takeIn(f found, boot string) (write []record, remove []string) {
	kept := map[string]bool{}
	for _, session := range l {
		if slices.Contains(f.left, fileName(session.ID)) {
			continue
		}
		kept[session.ID] = true
		write = append(write, record{Boot: boot, Session: session.Session})
	}
	for id, r := range f.records {
		if r.Session.State == domain.StateCreating && !kept[id] {
			remove = append(remove, id)
		}
	}
	return write, remove
}

// listBoot is the boot the list was last written in, by its time: it names
// none.
func (s *Store) listBoot() string {
	info, err := os.Stat(s.listPath())
	if err != nil || s.opts.BootTime == nil {
		return s.opts.BootID
	}
	if booted, ok := s.opts.BootTime(); ok && booted.After(info.ModTime()) {
		return earlierBoot
	}
	return s.opts.BootID
}
