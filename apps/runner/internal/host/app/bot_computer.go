package app

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"syscall"
	"unicode/utf8"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// BotComputer is what the Computer tab shows of a bot's home: at most
// maxEntries files and folders, depth first by path (the `.noindex` folders
// and hidden ones left out, see domain.BotComputerSkipped), and its newest
// maxJobs jobs.
// A home not laid out yet answers LaidOut false and nothing else. It reads
// only: no lock, no commit.
func (s *Service) BotComputer(home string, maxEntries, maxJobs int) (domain.BotComputer, error) {
	if err := domain.CheckExecHome(home); err != nil {
		return domain.BotComputer{}, domain.ErrBotTurnFolder.WithDetail("%v", err)
	}
	dir := filepath.Join(s.workspace, domain.BotsDir, home)
	if _, err := os.Stat(filepath.Join(dir, ".oppenheimer", "meta.json")); errors.Is(err, fs.ErrNotExist) {
		return domain.BotComputer{}, nil
	} else if err != nil {
		return domain.BotComputer{}, err
	}
	view := domain.BotComputer{LaidOut: true}
	stop := errors.New("full")
	err := filepath.WalkDir(dir, func(p string, entry fs.DirEntry, err error) error {
		if err != nil {
			if p == dir {
				return err
			}
			// A folder the account cannot read is left out, not the whole view.
			return nil
		}
		if p == dir {
			return nil
		}
		if entry.IsDir() && domain.BotComputerSkipped(entry.Name()) {
			return fs.SkipDir
		}
		// A pipe, a socket or a device is left out: opening a pipe to read it
		// would wait for a writer.
		if !entry.IsDir() && !entry.Type().IsRegular() && entry.Type()&fs.ModeSymlink == 0 {
			return nil
		}
		rel, _ := filepath.Rel(dir, p)
		// A name that is not UTF-8 could not be asked for again once it
		// crossed the wire as JSON, and a path past the wire's limit would
		// drop the whole view: both are left out, and the view says so.
		if !utf8.ValidString(rel) || len(rel) >= domain.BotComputerPathMax {
			view.Truncated = true
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if len(view.Entries) == maxEntries {
			view.Truncated = true
			return stop
		}
		info, err := entry.Info()
		if err != nil {
			return nil //nolint:nilerr // gone since the listing: left out
		}
		item := domain.BotComputerEntry{Path: filepath.ToSlash(rel), Modified: info.ModTime().UTC()}
		if entry.IsDir() {
			item.Path += "/"
		} else {
			item.Bytes = info.Size()
		}
		view.Entries = append(view.Entries, item)
		return nil
	})
	if err != nil && !errors.Is(err, stop) {
		return domain.BotComputer{}, err
	}
	jobs, err := s.Jobs(home)
	if err != nil {
		return domain.BotComputer{}, err
	}
	if len(jobs) > maxJobs {
		jobs = jobs[:maxJobs]
	}
	view.Jobs = jobs
	return view, nil
}

// BotComputerFile is the start of one file of the home, at most max bytes. The
// path is resolved with its links and must stay inside the home: a link
// that points out is refused like a missing file.
func (s *Service) BotComputerFile(home, rel string, max int64) (domain.BotComputerFile, error) {
	if err := domain.CheckExecHome(home); err != nil {
		return domain.BotComputerFile{}, domain.ErrBotTurnFolder.WithDetail("%v", err)
	}
	clean := path.Clean("/" + filepath.ToSlash(rel))
	if strings.ContainsRune(rel, 0) || clean == "/" {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	}
	root, err := filepath.EvalSymlinks(filepath.Join(s.workspace, domain.BotsDir, home))
	if err != nil {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	}
	target, err := filepath.EvalSymlinks(filepath.Join(root, filepath.FromSlash(clean)))
	if err != nil || !strings.HasPrefix(target, root+string(filepath.Separator)) {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	}
	// Checked before it is opened: opening a pipe would wait for a writer.
	if info, err := os.Stat(target); err != nil || !info.Mode().IsRegular() {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	}
	file, err := os.OpenFile(target, os.O_RDONLY|syscall.O_NONBLOCK, 0) //nolint:gosec // resolved and checked to be inside the home above
	if err != nil {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	}
	defer func() { _ = file.Close() }()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	}
	data, err := io.ReadAll(io.LimitReader(file, max))
	if err != nil {
		return domain.BotComputerFile{}, err
	}
	return computerText(data, info.Size(), int64(len(data)) < info.Size(), false), nil
}

// BotComputerJobLog is the end of one job's log, at most max bytes.
func (s *Service) BotComputerJobLog(home, id string, max int64) (domain.BotComputerFile, error) {
	job, err := s.Job(home, id)
	if errors.Is(err, domain.ErrBotJobNotFound) {
		return domain.BotComputerFile{}, domain.ErrBotComputerNoFile
	} else if err != nil {
		return domain.BotComputerFile{}, err
	}
	info, err := os.Stat(s.jobLog(home, job.ID))
	if errors.Is(err, fs.ErrNotExist) {
		return domain.BotComputerFile{}, nil
	} else if err != nil {
		return domain.BotComputerFile{}, err
	}
	text, err := tailFile(s.jobLog(home, job.ID), max)
	if err != nil {
		return domain.BotComputerFile{}, err
	}
	return computerText([]byte(text), info.Size(), info.Size() > max, true), nil
}

// computerText is the bytes as text, or none for what is not text: a NUL in
// its first 8 KiB, or no valid UTF-8 apart from a character cut at the end.
func computerText(data []byte, size int64, truncated, log bool) domain.BotComputerFile {
	sniff := data[:min(len(data), 8192)]
	text := data
	if truncated && !log {
		// A cut may split the last character.
		for i := 0; i < utf8.UTFMax && len(text) > 0 && !utf8.Valid(text); i++ {
			text = text[:len(text)-1]
		}
	}
	if bytes.IndexByte(sniff, 0) >= 0 || !utf8.Valid(text) {
		return domain.BotComputerFile{Bytes: size, Truncated: truncated, Binary: true}
	}
	return domain.BotComputerFile{Text: string(text), Bytes: size, Truncated: truncated}
}
