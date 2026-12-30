package cli

import (
	"errors"
	"fmt"
	"io"
	"net/http"

	pairdomain "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/pairing/domain"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Exit codes are a public contract: a script that wraps the installer can
// branch on them, so a number never changes meaning once published.
const (
	ExitOK          = 0
	ExitFailure     = 1
	ExitUsage       = 2
	ExitAuth        = 3
	ExitForbidden   = 4
	ExitNotFound    = 5
	ExitUnreachable = 6
	// ExitIncomplete is an uninstall that erased this host's identity but
	// could not unpair it at the control plane (PAIR_009): done here, not
	// there, and a person still has to remove the host from the console.
	ExitIncomplete = 7
)

// exitByCode is the outcomes whose exit code is not their status's: a
// partial result that a status alone would read as something else.
var exitByCode = map[string]int{
	pairdomain.ErrStillPaired.Code: ExitIncomplete,
}

// exitForCode finds an outcome in exitByCode anywhere in err's tree, so an
// uninstall whose service removal also failed still exits as incomplete
// rather than as the first problem joined before it.
func exitForCode(err error) (int, bool) {
	var prob *problem.Error
	if errors.As(err, &prob) {
		if code, ok := exitByCode[prob.Code]; ok {
			return code, true
		}
	}
	var joined interface{ Unwrap() []error }
	if errors.As(err, &joined) {
		for _, e := range joined.Unwrap() {
			if code, ok := exitForCode(e); ok {
				return code, true
			}
		}
	}
	return 0, false
}

// ExitCode maps an error onto the contract. A problem document carries the
// status that decides it; anything else is a plain failure.
func ExitCode(err error) int {
	if err == nil {
		return ExitOK
	}
	if code, ok := exitForCode(err); ok {
		return code
	}
	var prob *problem.Error
	if !errors.As(err, &prob) {
		return ExitFailure
	}
	switch prob.Status {
	case http.StatusUnauthorized:
		return ExitAuth
	case http.StatusForbidden:
		return ExitForbidden
	case http.StatusNotFound, http.StatusPreconditionRequired:
		return ExitNotFound
	case http.StatusBadGateway, http.StatusServiceUnavailable, http.StatusGatewayTimeout:
		return ExitUnreachable
	default:
		return ExitFailure
	}
}

// printer writes the CLI's output and remembers the first failure, so a
// closed pipe is reported once instead of ignored at every line.
type printer struct {
	w   io.Writer
	err error
}

func newPrinter(w io.Writer) *printer { return &printer{w: w} }

func (p *printer) printf(format string, args ...any) {
	if p.err != nil {
		return
	}
	_, p.err = fmt.Fprintf(p.w, format, args...)
}

func (p *printer) println(args ...any) {
	if p.err != nil {
		return
	}
	_, p.err = fmt.Fprintln(p.w, args...)
}

// look is how the printer's writer is decorated: plain unless it is a
// terminal (look.go).
func (p *printer) look() Look { return LookFor(p.w) }

func (p *printer) print(text string) {
	if p.err != nil {
		return
	}
	_, p.err = io.WriteString(p.w, text)
}

// problemLine is a problem as one line — title, detail, code — the way the
// command line prints an error, so a nested cause reads the same.
func problemLine(err error) string {
	var prob *problem.Error
	if !errors.As(err, &prob) {
		return err.Error()
	}
	text := prob.Title
	if prob.Detail != "" {
		text += ": " + prob.Detail
	}
	if prob.Code != "" {
		text += " (" + prob.Code + ")"
	}
	return text
}

func isNotPaired(err error) bool {
	var prob *problem.Error
	return errors.As(err, &prob) && prob.Code == "PAIR_001"
}

func detail(err error) string {
	var prob *problem.Error
	if errors.As(err, &prob) && prob.Detail != "" {
		return prob.Detail
	}
	return err.Error()
}
