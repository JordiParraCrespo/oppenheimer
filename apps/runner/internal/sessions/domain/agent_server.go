package domain

import (
	"crypto/rand"
	"encoding/base64"
)

// AgentServer is where an agent's local API listens and the password it
// asks for. The port is on 127.0.0.1 only, and the password is the session's
// own, so another account on the host cannot drive the agent through it.
type AgentServer struct {
	Port     int    `json:"port"`
	Password string `json:"password"`
	// Since is when the session first launched, in Unix milliseconds: a
	// conversation of the agent's not touched since then is an older one in
	// the same folder, never this session's.
	Since int64 `json:"since,omitempty"`
	// Directory is where the agent runs. OpenCode keeps one store per
	// repository, so the worktrees of one repository share it, and only the
	// directory tells this session's conversations from another's.
	Directory string `json:"directory,omitempty"`
	// Conversation is the agent's conversation the session's own process was
	// last heard working in, or "" until it is. OpenCode does not take a name
	// for the one it starts, and another OpenCode in the same folder writes to
	// the same store, so this, not the newest one there, is the session's. It
	// is saved, so the chat still finds it after the runner restarts, and kept
	// across a launch, like Since.
	Conversation string `json:"conversation,omitempty"`
}

// AgentServerUser is the user name the agent's API takes with the password.
const AgentServerUser = "opencode"

// ServesConversation says whether the agent keeps its conversation behind a
// local API the runner opens for it at launch.
func (a Agent) ServesConversation() bool {
	return a == AgentOpenCode
}

// NewAgentServer mints a password for an agent's API on port, for the
// agent running in directory.
func NewAgentServer(port int, since int64, directory string) (AgentServer, error) {
	raw := make([]byte, 24)
	if _, err := rand.Read(raw); err != nil {
		return AgentServer{}, err
	}
	return AgentServer{
		Port: port, Password: base64.RawURLEncoding.EncodeToString(raw), Since: since, Directory: directory,
	}, nil
}

// ServerEnv is the environment that hands the agent its API's credentials,
// or nil. It is the session's tmux environment, never the launch command
// line: the line is the arguments of the `runner pty` wrapper, which lives
// as long as the agent, and any account on the host can read a process's
// arguments.
func (l Launch) ServerEnv(agent Agent) map[string]string {
	if l.Server == nil || !agent.ServesConversation() {
		return nil
	}
	return map[string]string{
		"OPENCODE_SERVER_USERNAME": AgentServerUser,
		"OPENCODE_SERVER_PASSWORD": l.Server.Password,
	}
}
