package domain

import (
	"net/http"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// BotComputerPathMax is the longest path, in bytes, the tab lists: the
// wire's schema takes 1,024 characters, and a byte is never fewer.
const BotComputerPathMax = 1024

// ErrBotComputerNoFile answers a read of a path the home does not hold as a
// file the tab may show: missing, a folder, or outside the home.
var ErrBotComputerNoFile = problem.New("BOTTURN_013", http.StatusNotFound, "No such file in the bot's home")

// BotComputer is what the Computer tab shows of a home: its entries, depth
// first by path, and its jobs, newest first.
type BotComputer struct {
	LaidOut   bool
	Entries   []BotComputerEntry
	Truncated bool
	Jobs      []BotJob
}

// BotComputerEntry is one file or folder; a folder's path ends in `/`.
type BotComputerEntry struct {
	Path     string
	Bytes    int64
	Modified time.Time
}

// BotComputerFile is a file's start or a log's end, as text.
type BotComputerFile struct {
	Text      string
	Bytes     int64
	Truncated bool
	Binary    bool
}

// BotComputerSkipped says whether the tab leaves a folder out: what the
// home's git ignores (every `.noindex` folder: scratch, the installed
// environments), and hidden folders.
func BotComputerSkipped(name string) bool {
	switch name {
	case "__pycache__", "venv", "node_modules":
		return true
	}
	return strings.HasSuffix(name, ".noindex") || strings.HasPrefix(name, ".")
}
