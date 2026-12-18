package app

import "github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"

// AccountReaders are the adapters that read and write an agent's own home
// (its transcripts, its trusted folders, its settings), built over one
// account's homes. On a machine several accounts paired, each account's
// agents keep a home of their own, so what one account's session reads is
// never another's.
type AccountReaders struct {
	Transcripts     Transcripts
	Trust           Trust
	ModelSettings   ModelSettings
	OwnInstructions OwnInstructions
}

// ownReaders is the readers over session's account's own homes, when the
// session runs on them: the one place that decides own homes or the
// system's.
func (s *Service) ownReaders(session domain.Session) (AccountReaders, bool) {
	if s.readers == nil || !session.OwnHomes {
		return AccountReaders{}, false
	}
	return s.readers(session.Owner)
}

// readersOf is the readers of session's account: its own set when the
// session runs on its account's own homes, else the service's, over the
// system homes. An account's own set is used whole: a reader it lacks is
// none, never the system homes' one, which hold another account's logins.
func (s *Service) readersOf(session domain.Session) AccountReaders {
	if own, ok := s.ownReaders(session); ok {
		return own
	}
	return AccountReaders{Transcripts: s.transcripts, Trust: s.trust, ModelSettings: s.modelSettings, OwnInstructions: s.own}
}

// meterOf is the usage meter of session's account, if its transcripts
// reader measures.
func (s *Service) meterOf(session domain.Session) (UsageReader, bool) {
	meter, ok := s.readersOf(session).Transcripts.(UsageReader)
	return meter, ok
}

// transcriptsFor is readersOf's transcripts, with fallback in place of the
// service's own for a session on the system homes.
func (s *Service) transcriptsFor(session domain.Session, fallback Transcripts) Transcripts {
	if own, ok := s.ownReaders(session); ok {
		return own.Transcripts
	}
	return fallback
}
