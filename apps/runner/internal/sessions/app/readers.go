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

// readersOf is the readers of session's account: its own set when the
// account has homes of its own, else the service's, over the system homes.
// An account's own set is used whole: a reader it lacks is none, never the
// system homes' one, which hold another account's logins.
func (s *Service) readersOf(session domain.Session) AccountReaders {
	if s.readers != nil {
		if own, ok := s.readers(session.Owner); ok {
			return own
		}
	}
	return AccountReaders{Transcripts: s.transcripts, Trust: s.trust, ModelSettings: s.modelSettings, OwnInstructions: s.own}
}

// meterOf is the usage meter of session's account, if its transcripts
// reader measures.
func (s *Service) meterOf(session domain.Session) (UsageReader, bool) {
	meter, ok := s.readersOf(session).Transcripts.(UsageReader)
	return meter, ok
}

func (s *Service) transcriptsFor(session domain.Session, fallback Transcripts) Transcripts {
	if s.readers != nil {
		if own, ok := s.readers(session.Owner); ok {
			return own.Transcripts
		}
	}
	return fallback
}
