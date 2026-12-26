package file

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/atomicfile"
)

var _ app.Registry = (*Registry)(nil)

// The registry's files inside the runner home.
const (
	IndexFile     = "identities.json"
	IdentitiesDir = "identities"
)

// LayoutVersion is the identity layout this runner writes and reads. Version
// 1 is the single `config.json` beside `host.key` in the runner home, which
// has no index file; version 2 is one folder per account under
// `identities/`, listed in `identities.json`.
const LayoutVersion = 2

// index is identities.json: the layout's version and the accounts paired on
// this machine, the first paired first.
type index struct {
	Version  int      `json:"version"`
	Accounts []string `json:"accounts"`
	// Migrated is the account of the identity an older runner kept, when
	// Migrate moved one: what it left unowned (its cloud starts) is that
	// account's, whichever process migrated and whenever it is next read.
	Migrated string `json:"migrated,omitempty"`
}

// Registry is every identity on this machine, one per account:
//
//	<home>/identities.json                      {"version": 2, "accounts": [...]}
//	<home>/identities/<account>/config.json     0600
//	<home>/identities/<account>/host.key        0600
//
// A machine an older runner paired keeps its one identity in the home itself
// until Migrate moves it. The old files are left in place until DropLegacy,
// so a rollback to the older runner before the new layout has served a link
// still finds the identity it wrote; after that, an older runner finds no
// `config.json` and refuses to run rather than read half of the new layout.
type Registry struct{ home string }

// NewRegistry builds the registry rooted at the runner home.
func NewRegistry(home string) *Registry { return &Registry{home: home} }

func (r *Registry) indexPath() string { return filepath.Join(r.home, IndexFile) }

func (r *Registry) dir(account string) string {
	return filepath.Join(r.home, IdentitiesDir, account)
}

// legacy is the store an older runner wrote.
func (r *Registry) legacy() *Store { return New(r.home) }

// read answers the index, or ok false when there is none yet.
func (r *Registry) read() (index, bool, error) {
	raw, err := os.ReadFile(r.indexPath())
	if errors.Is(err, os.ErrNotExist) {
		return index{}, false, nil
	}
	if err != nil {
		return index{}, false, err
	}
	var idx index
	if err := json.Unmarshal(raw, &idx); err != nil {
		return index{}, false, fmt.Errorf("read %s: %w", r.indexPath(), err)
	}
	if idx.Version > LayoutVersion {
		return index{}, false, fmt.Errorf("%w: %s is version %d, this runner reads %d",
			domain.ErrLayoutNewer, r.indexPath(), idx.Version, LayoutVersion)
	}
	return idx, true, nil
}

func (r *Registry) write(idx index) error {
	if err := os.MkdirAll(r.home, 0o700); err != nil {
		return err
	}
	idx.Version = LayoutVersion
	if idx.Accounts == nil {
		idx.Accounts = []string{}
	}
	raw, err := json.MarshalIndent(idx, "", "  ")
	if err != nil {
		return err
	}
	return atomicfile.Write(r.indexPath(), append(raw, '\n'), 0o600)
}

// Version is the layout the machine is on: 2 once migrated, 1 while an older
// runner's single identity is still where it left it, and 0 for a machine
// that was never paired.
func (r *Registry) Version() (int, error) {
	if _, ok, err := r.read(); err != nil || ok {
		return LayoutVersion, err
	}
	if _, err := os.Stat(r.legacy().ConfigPath()); err == nil {
		return 1, nil
	}
	return 0, nil
}

// Accounts lists the identities, the first paired first. Before Migrate, a
// machine an older runner paired lists the account of its one identity.
func (r *Registry) Accounts() ([]string, error) {
	idx, ok, err := r.read()
	if err != nil {
		return nil, err
	}
	if ok {
		return slices.Clone(idx.Accounts), nil
	}
	identity, _, err := r.legacy().Load()
	if errors.Is(err, domain.ErrNotPaired) || (err == nil && identity.HostID == "") {
		return nil, nil
	}
	if err != nil && identity.HostID == "" {
		return nil, err
	}
	return []string{identity.Account()}, nil
}

// Store is one account's identity. Before Migrate, the account of the older
// runner's identity is that identity, where it was written.
func (r *Registry) Store(account string) (app.Store, error) {
	if err := domain.ValidateAccount(account); err != nil {
		return nil, err
	}
	_, ok, err := r.read()
	if err != nil {
		return nil, err
	}
	if !ok {
		if accounts, err := r.Accounts(); err == nil && slices.Contains(accounts, account) {
			return r.legacy(), nil
		}
	}
	return New(r.dir(account)), nil
}

// Migrate moves an older runner's single identity into its account's
// folder and writes the index. It is idempotent: a machine already on this
// layout, or never paired, is left as it is, and a migration cut short
// (the identity copied, the index not yet written) is done again whole.
func (r *Registry) Migrate() (bool, error) {
	if _, ok, err := r.read(); err != nil || ok {
		return false, err
	}
	identity, key, err := r.legacy().Load()
	if errors.Is(err, domain.ErrNotPaired) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	account := identity.Account()
	if err := domain.ValidateAccount(account); err != nil {
		return false, err
	}
	if err := os.MkdirAll(filepath.Join(r.home, IdentitiesDir), 0o700); err != nil {
		return false, err
	}
	if err := New(r.dir(account)).Save(identity, key); err != nil {
		return false, err
	}
	return true, r.write(index{Accounts: []string{account}, Migrated: account})
}

// Migrated is the account of the identity Migrate moved from an older
// runner's layout, "" on a machine that was never on it.
func (r *Registry) Migrated() (string, error) {
	idx, _, err := r.read()
	return idx.Migrated, err
}

// Add records account as paired, after the others; it is a no-op for one
// already listed. The identity's own files are its Store's to write.
func (r *Registry) Add(account string) error {
	if err := domain.ValidateAccount(account); err != nil {
		return err
	}
	if _, err := r.Migrate(); err != nil {
		return err
	}
	idx, _, err := r.read()
	if err != nil {
		return err
	}
	if slices.Contains(idx.Accounts, account) {
		return nil
	}
	idx.Accounts = append(idx.Accounts, account)
	return r.write(idx)
}

// Remove forgets account's identity: its entry, then its folder.
func (r *Registry) Remove(account string) error {
	if err := domain.ValidateAccount(account); err != nil {
		return err
	}
	if _, err := r.Migrate(); err != nil {
		return err
	}
	idx, _, err := r.read()
	if err != nil {
		return err
	}
	idx.Accounts = slices.DeleteFunc(idx.Accounts, func(a string) bool { return a == account })
	if err := r.write(idx); err != nil {
		return err
	}
	return os.RemoveAll(r.dir(account))
}

// DropLegacy removes the older runner's files once the new layout has
// served a link. A machine not migrated yet keeps them: they are its only
// identity.
func (r *Registry) DropLegacy() error {
	if _, ok, err := r.read(); err != nil || !ok {
		return err
	}
	return r.legacy().Clear()
}
