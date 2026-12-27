package app

import (
	"context"
	"errors"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// Restart recreates window 0 where the session ran: its checkout, or its
// folder. It is the Restart button on a session that stopped when the host
// rebooted.
//
// One whose create an earlier runner did not get to finish is finished
// instead: its agent never started, so there is no conversation to reopen and
// its first task is still to be given.
func (s *Service) Restart(ctx context.Context, id string) (domain.Session, error) {
	release, err := s.hold(ctx, id)
	if err != nil {
		return domain.Session{}, err
	}
	defer release()
	if left, ok := s.leftUnfinished(id); ok {
		return s.finish(ctx, left)
	}
	if up, err := s.forgottenUp(ctx, id); err != nil {
		return domain.Session{}, err
	} else if up {
		return domain.Session{}, domain.ErrNotRunning.WithDetail(
			"this host lost its record of session %s, and its agent is still running in tmux; close the session to end it", id)
	}
	session, over, err := s.gone(ctx, id, "")
	if err != nil {
		return domain.Session{}, err
	}
	if over {
		return domain.Session{}, domain.ErrNotRunning.WithDetail(
			"session %s is closed; where it ran is gone from this host", id)
	}
	if alive, err := s.terminals.Has(ctx, session.TmuxName()); err != nil {
		return domain.Session{}, err
	} else if alive {
		return session, nil
	}
	// A restart continues the conversation rather than starting a second one.
	//
	// Two reasons, and either alone would be enough. The agent keeps the
	// transcript, so reopening it is what the person pressing Restart means:
	// the pane came back, not the work. And the id that names it was already
	// used at create — `claude --session-id` refuses an id that exists — so
	// replaying the create arguments would simply fail.
	//
	// Resuming also drops the stored first task, which is right: the
	// conversation already holds it, and sending it again would ask for the
	// same work twice.
	//
	// The conversation is the one the agent was last in, which a `/clear`
	// or a `/resume` since the launch made another than the one it opened,
	// even when the poll loop has not kept it yet (FindReportedConversations).
	if moved := s.movedConversation(session); moved != "" {
		session.Launch.Conversation = moved
	}
	session.Launch.Server = s.agentServer(session.Agent, session.Launch.Server, session.Cwd())
	// `--continue` may reopen a teleported conversation under a name of its
	// own, so it is looked for again from now (FindTeleported).
	if session.Launch.Teleport != "" {
		session.Launch.Conversation = ""
		session.Launch.TeleportSince = s.now().UTC()
	}
	launch := session.Launch
	launch.Resume = true
	if reader := s.readersOf(session).Transcripts; reader != nil {
		launch.Saved = reader.SavedConversation(session)
	}
	s.decorate(&launch, session.Agent, session, true)
	letLaunch := s.holdLaunch(ctx, session.ID, session.Agent)
	line, missing := s.commandLine(launch, session.Agent, session.ID, 0)
	err = s.terminals.Create(ctx, session.TmuxName(), session.Cwd(), line, s.sessionEnv(session))
	letLaunch()
	if err != nil {
		return domain.Session{}, err
	}
	session.Windows = []domain.Window{{Index: 0, Name: string(session.Agent), Agent: true, Waiting: missing}}
	if missing {
		s.openInstallTab(ctx, &session)
	}
	launched, windows := session.Launch, session.Windows
	if session = s.decide(session, domain.StateStarting, "", func(cur *domain.Session) {
		cur.Launch, cur.Windows = launched, windows
	}); session.State == domain.StateClosed {
		return domain.Session{}, errors.Join(
			domain.ErrNotRunning.WithDetail("session %s was closed while it restarted", id), s.endTerminal(ctx, session))
	}
	return session, nil
}

// Adopt reconciles with the tmux server after a restart: sessions whose tmux
// session is still there are taken back over, the rest are marked stopped.
// Nothing is killed here — an orphan is only ever a session this runner
// created, and deciding to kill one is the control plane's call, not a
// side effect of booting.
func (s *Service) Adopt(ctx context.Context) ([]domain.Session, error) {
	if err := s.terminals.Available(ctx); err != nil {
		return nil, err
	}
	live, err := s.terminals.List(ctx)
	if err != nil {
		return nil, err
	}
	running := map[string]bool{}
	for _, name := range live {
		running[name] = true
	}

	var adopted []domain.Session
	for _, session := range s.List() {
		if session.State == domain.StateClosed {
			continue
		}
		if !running[session.TmuxName()] {
			s.decide(session, domain.StateStopped, "")
			continue
		}
		windows, err := s.terminals.Windows(ctx, session.TmuxName())
		adopted = append(adopted, s.decide(session, domain.StateUnknown, session.LoginURL, func(cur *domain.Session) {
			if err == nil && len(windows) > 0 {
				cur.Windows = domain.KeepWaiting(cur.Windows, windows)
			}
		}))
	}
	return adopted, nil
}
