package domain

import "context"

type sessionKey struct{}

// WithSession marks ctx as work done for one session. The git a create or a
// close runs reads it, so the credential helper git calls can name the
// session whose token it wants — the same id a session's own shell carries.
func WithSession(ctx context.Context, id string) context.Context {
	return context.WithValue(ctx, sessionKey{}, id)
}

// SessionOf is the session ctx does work for, or "" for none.
func SessionOf(ctx context.Context) string {
	id, _ := ctx.Value(sessionKey{}).(string)
	return id
}

type shellKey struct{}

// ShellGit names the variables of a person's shell that say how git reaches a
// remote over SSH: their ssh-agent, and the ssh they told git to use.
var ShellGit = []string{"SSH_AUTH_SOCK", "GIT_SSH", "GIT_SSH_COMMAND"}

// WithShell marks ctx as work a person asked for from a shell on the host: the
// git it runs has that shell's own ShellGit variables, which the service does
// not. Anything else in shell is dropped.
func WithShell(ctx context.Context, shell map[string]string) context.Context {
	var env []string
	for _, name := range ShellGit {
		if value, ok := shell[name]; ok {
			env = append(env, name+"="+value)
		}
	}
	return context.WithValue(ctx, shellKey{}, env)
}

// ShellOf is the environment WithShell added, as `NAME=value`.
func ShellOf(ctx context.Context) []string {
	env, _ := ctx.Value(shellKey{}).([]string)
	return env
}
