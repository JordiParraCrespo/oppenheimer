package app

import (
	"context"
	"strings"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// RemoteControlPolicy is whether Claude Code sessions here register with
// Remote Control.
func (s *Service) RemoteControlPolicy() (domain.RemoteControlPolicy, error) {
	if s.remoteControlPolicy == nil {
		return domain.RemoteControlPolicy{}, nil
	}
	policy, err := s.remoteControlPolicy.Load()
	if err != nil {
		return domain.RemoteControlPolicy{}, domain.ErrRemoteControlPolicyFile.WithDetail("%v", err).WithCause(err)
	}
	return policy, nil
}

// SetRemoteControlPolicy saves it, as the control plane sends it (the
// account's "Show sessions in the Claude app"). Turning it
// on asks the host's `claude` first: a version that does not take
// `--remote-control` exits on it, which would fail every Claude Code session
// here.
func (s *Service) SetRemoteControlPolicy(ctx context.Context, policy domain.RemoteControlPolicy) error {
	if s.remoteControlPolicy == nil {
		return domain.ErrRemoteControlPolicyFile.WithDetail("this runner keeps no remote control setting")
	}
	if policy.Enabled {
		if s.claudeHelp == nil {
			return domain.ErrRemoteControlUnsupported.WithDetail("this runner cannot ask claude which flags it takes")
		}
		help, err := s.claudeHelp(ctx)
		if err != nil {
			return domain.ErrRemoteControlUnsupported.WithDetail("claude --help failed (%v); is Claude Code installed? (runner agents install claude)", err).WithCause(err)
		}
		if !strings.Contains(help, "--remote-control") {
			return domain.ErrRemoteControlUnsupported.WithDetail("this host's claude has no --remote-control; update it (runner agents install claude) and try again")
		}
	}
	if err := s.remoteControlPolicy.Save(policy); err != nil {
		return domain.ErrRemoteControlPolicyFile.WithDetail("%v", err).WithCause(err)
	}
	return nil
}

// ClaudeAccount is the claude.ai account the host's `claude` is signed in as,
// "" when none: the account Remote Control registers sessions under.
func (s *Service) ClaudeAccount() string {
	if s.account == nil {
		return ""
	}
	return s.account()
}
