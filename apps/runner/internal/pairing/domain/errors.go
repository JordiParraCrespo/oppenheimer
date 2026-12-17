package domain

import (
	"net/http"

	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

// Catalog entries for this context. Each has a row in apps/docs/docs/errors.md.
var (
	ErrNotRegistered   = problem.New("PAIR_001", http.StatusPreconditionRequired, "This host is not paired yet")
	ErrAlreadyRegisted = problem.New("PAIR_002", http.StatusConflict, "This host is already paired")
	ErrTokenRejected   = problem.New("PAIR_003", http.StatusUnauthorized, "The registration token was rejected")
	ErrKeyStore        = problem.New("PAIR_004", http.StatusInternalServerError, "The host key could not be read or written")
	ErrControlPlaneURL = problem.New("PAIR_005", http.StatusBadRequest, "The control plane URL is not usable")
	ErrUnreachable     = problem.New("PAIR_006", http.StatusBadGateway, "The control plane could not be reached")
	ErrRateLimited     = problem.New("PAIR_007", http.StatusTooManyRequests, "The control plane is limiting registrations")
	ErrRevokeRefused   = problem.New("PAIR_008", http.StatusUnauthorized, "The control plane refused to unpair this host")
	ErrStillPaired     = problem.New("PAIR_009", http.StatusBadGateway, "This host was erased here but is still paired at the control plane")
	ErrLayout          = problem.New("PAIR_010", http.StatusConflict, "The identities on this host were written by a newer runner")
	ErrNoIdentity      = problem.New("PAIR_011", http.StatusNotFound, "No account by that id is paired on this host")
)
