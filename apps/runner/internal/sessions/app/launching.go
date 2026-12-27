package app

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/domain"
)

// agentServer is where the session's agent serves its conversation from
// this launch on: a fresh port and password each time, since the last port
// may be another process's by now, keeping when the session first launched
// (previous, nil on a create). None for an agent that serves nothing, or when
// no port could be found: the agent then runs as it always did, without a
// chat view.
func (s *Service) agentServer(agent domain.Agent, previous *domain.AgentServer, directory string) *domain.AgentServer {
	if !agent.ServesConversation() || s.freePort == nil {
		return nil
	}
	port, err := s.freePort()
	if err != nil {
		return nil
	}
	since := s.now().UnixMilli()
	if previous != nil && previous.Since != 0 {
		since = previous.Since
	}
	server, err := domain.NewAgentServer(port, since, directory)
	if err != nil {
		return nil
	}
	if previous != nil {
		server.Conversation = previous.Conversation
	}
	return &server
}

// sessionEnv is the session's tmux environment: the host's (Options.Env)
// and, for an agent that serves its conversation, its API's credentials,
// which must stay off the launch command line (domain.Launch.ServerEnv).
func (s *Service) sessionEnv(session domain.Session) map[string]string {
	env := s.env(session)
	server := session.Launch.ServerEnv(session.Agent)
	if len(server) == 0 {
		return env
	}
	merged := make(map[string]string, len(env)+len(server))
	for name, value := range env {
		merged[name] = value
	}
	for name, value := range server {
		merged[name] = value
	}
	return merged
}

// brief hands agent's launch in session the session note, the runner's MCP
// server for the session, and what the person already told the agent where
// a launch would replace it; each agent takes them its own way
// (domain/briefing.go).
func (s *Service) brief(launch *domain.Launch, agent domain.Agent, session domain.Session) {
	launch.Note = session.Note()
	if s.tools != nil {
		launch.Tools = s.tools(session.ID)
	}
	if own := s.readersOf(session).OwnInstructions; own != nil {
		launch.OwnInstructions = own.OwnInstructions(agent, session.Cwd())
	}
}

// statusLine is the status line command for window 0's agent of session,
// or for another window's with "", or "" when the runner draws none.
func (s *Service) statusLine(session string) string {
	if s.statusLines == nil {
		return ""
	}
	return s.statusLines(session)
}

// decorate sets what this host adds to a launch of agent in one of
// session's windows, and trusts its folder: the briefing, and the status
// line for every window. Only window 0's agent is the session's own: its
// status line names the session, it runs under the observer's wrapper, and
// it registers with Remote Control. Another window's status line names no
// session, so a second Claude's figures never reach the session's chat and
// its conversation never becomes the session's; it gets no wrapper, and no
// Remote Control, which would register the session twice.
func (s *Service) decorate(launch *domain.Launch, agent domain.Agent, session domain.Session, windowZero bool) {
	if windowZero {
		launch.StatusLine = s.statusLine(session.ID)
		launch.RemoteControl = s.remoteControlName(session)
		launch.Wrap = s.observer.wrap(session.ID)
	} else {
		launch.StatusLine = s.statusLine("")
	}
	s.brief(launch, agent, session)
	s.trustFolder(session, agent, session.Cwd())
	s.setModel(session, *launch, agent)
}

// remoteControlName is the name window 0's agent of session registers with
// Remote Control: the session's name on this host (`<repository>/<slug>`;
// the console's title is the control plane's), else its id; "" when the
// host's switch is off. A name that would read as a flag is not given.
func (s *Service) remoteControlName(session domain.Session) string {
	if s.remoteControl == nil || !s.remoteControl() {
		return ""
	}
	if name := strings.TrimSpace(session.Name); name != "" && !strings.HasPrefix(name, "-") {
		return name
	}
	return session.ID
}

// commandLine is what a window runs to start agent: launch's own line, or,
// when the agent is not on this host, one that says how to install it and
// starts it once it is there (domain.MissingAgentCommandLine). missing says
// which: the caller marks the window as waiting and opens the terminal the
// notice points at.
func (s *Service) commandLine(launch domain.Launch, agent domain.Agent, session string, window int) (line string, missing bool) {
	line = launch.CommandLine(agent)
	if line == "" || s.agentOnHost == nil {
		return line, false
	}
	installed, install := s.agentOnHost(agent.Command())
	if installed {
		return line, false
	}
	var ready []string
	if s.agentReady != nil {
		ready = s.agentReady(agent.Command())
	}
	var started string
	if s.agentStarted != nil {
		started = s.agentStarted.Marker(session, window)
	}
	return domain.MissingAgentCommandLine(agent.Command(), install, ready, line, started), true
}

// agentMissing refuses text for a window still waiting for its agent. That
// window drops what is typed (domain.MissingAgentCommandLine), so taking the
// text would report as sent a message nothing reads. Once the agent is
// there the window is marked as no longer waiting, and takes text as any
// agent's window does; a shell, and a window that never waited, always do.
func (s *Service) agentMissing(session domain.Session, window int) error {
	open, ok := session.Window(window)
	if !ok || !open.Waiting {
		return nil
	}
	command, ok := s.agentOf(session, open)
	if !ok {
		return nil
	}
	started, installed, install := s.agentStartedIn(session, open, command)
	switch {
	case started:
		s.commit(session.ID, func(cur domain.Session, known bool) (domain.Session, bool) {
			if !known {
				return cur, false
			}
			for i := range cur.Windows {
				if cur.Windows[i].Index == window {
					cur.Windows[i].Waiting = false
				}
			}
			return cur, true
		})
		return nil
	case installed:
		return domain.ErrNotReady.WithDetail("%s is starting", command)
	case install != "":
		return domain.ErrNotReady.WithDetail("%s is not installed on this host; install it with %s", command, install)
	default:
		return domain.ErrNotReady.WithDetail("%s is not installed on this host", command)
	}
}

// agentStartedIn says whether a waiting window has handed off to its agent;
// while it has not, whether the agent is on the host already (the window is
// about to start it) and, when it is not, the command that installs it. With
// no AgentStarted, the agent on the host counts as started.
func (s *Service) agentStartedIn(session domain.Session, window domain.Window, command string) (started, installed bool, install string) {
	installed, install = s.agentOnHost(command)
	if s.agentStarted == nil {
		return installed, false, install
	}
	if s.agentStarted.Started(session.ID, window.Index) {
		return true, false, ""
	}
	if installed {
		return false, true, ""
	}
	return false, false, install
}

// agentOf is the command of the agent a window runs, for a lookup on the
// host: the session's own in window 0, the one a window is named after in
// any other. ok is false when there is nothing to look up with, or no agent
// to look up.
func (s *Service) agentOf(session domain.Session, window domain.Window) (command string, ok bool) {
	if s.agentOnHost == nil {
		return "", false
	}
	agent := session.Agent
	if window.Index != 0 {
		if agent, ok = domain.AgentFromCatalogID(window.Name); !ok {
			return "", false
		}
	}
	return agent.Command(), agent.Command() != ""
}

// openInstallTab opens the shell tab a missing agent's notice points at, in
// the session's folder, and adds it to session's windows. A tab that cannot
// be opened leaves the notice and the waiting window as they are: the person
// can still open one from the console.
func (s *Service) openInstallTab(ctx context.Context, session *domain.Session) {
	index, err := s.terminals.NewWindow(ctx, session.TmuxName(), session.Cwd(), "")
	if err != nil {
		return
	}
	session.Windows = append(session.Windows, domain.Window{Index: index, Name: "shell"})
}

// holdLaunch waits, through the gate, until nothing is replacing the agent's
// executable. The blank terminal launches nothing and never waits.
//
// The caller holds id's turn. A command that comes to end the session ends the
// wait (holdToEnd): the agent starts at once, and is then ended.
func (s *Service) holdLaunch(ctx context.Context, id string, agent domain.Agent) (release func()) {
	command := agent.Command()
	if s.gate == nil || command == "" {
		return func() {}
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	s.mu.Lock()
	e := s.entryLocked(id)
	e.letLaunch = cancel
	if e.ending > 0 {
		cancel()
	}
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		e.letLaunch = nil
	}()
	return s.gate.Hold(ctx, command)
}

// setModel puts the launch's model in the agent's own settings file, for an
// agent that takes none on its command line (domain.Launch.ModelSetting). A
// failure leaves the agent on the model it had; the adapter logs it.
func (s *Service) setModel(session domain.Session, launch domain.Launch, agent domain.Agent) {
	setting, ok := launch.ModelSetting(agent)
	settings := s.readersOf(session).ModelSettings
	if !ok || settings == nil {
		return
	}
	_ = settings.SetModel(agent, setting)
}

// trustFolder marks the folder a launch starts in as trusted, so the agent
// starts working instead of waiting on a question about a folder the runner
// itself made for it. A failure only leaves the question on the screen; the
// adapter logs it.
func (s *Service) trustFolder(session domain.Session, agent domain.Agent, dir string) {
	trust := s.readersOf(session).Trust
	if trust == nil {
		return
	}
	_ = trust.Trust(agent, dir)
}
