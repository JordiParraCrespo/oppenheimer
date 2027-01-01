package app

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
)

// BotTurn runs one turn of a bot (`bot.turn`) as headless Claude Code in the
// bot's own folder, handing line each line of its stream-json output as it
// comes. A turn has the shell, so only a host whose exec policy is `full`
// runs one; the policy is read from disk on every call, as Exec reads it. A
// bot has one turn at a time here; a second is refused, not queued, since the
// control plane already queues a bot's turns.
func (s *Service) BotTurn(ctx context.Context, req domain.BotTurnRequest, line func(string)) (domain.BotTurnEnd, error) {
	if s.botTurns == nil || s.agentPath == nil {
		return domain.BotTurnEnd{}, domain.ErrBotTurnStart.WithDetail("this runner runs no bots' turns")
	}
	if req.Guest {
		return s.guestTurn(ctx, req, line)
	}
	policy, err := s.ExecPolicy()
	if err != nil {
		return domain.BotTurnEnd{}, err
	}
	if policy.Mode != domain.ExecFull {
		return domain.BotTurnEnd{}, domain.ErrBotTurnNeedsFull.WithDetail(
			"a bot's turn has a shell, and this host's exec mode is %s; the person on this host can allow it with `runner exec mode full`", policy.Mode)
	}
	if s.workspace == "" {
		return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("this runner has no workspaces folder")
	}
	if err := domain.CheckExecHome(req.Home); err != nil {
		return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("%v", err).WithCause(err)
	}
	program, err := s.turnAgent(ctx)
	if err != nil {
		return domain.BotTurnEnd{}, err
	}

	// A job's end or a Settings write holds the home for a moment; a turn
	// waits that out rather than failing as busy. Another turn holds it
	// longer, and is still refused.
	claimCtx, cancelClaim := context.WithTimeout(ctx, turnClaimWait)
	claimed := s.waitForHome(claimCtx, req.Home) == nil
	cancelClaim()
	if !claimed {
		return domain.BotTurnEnd{}, domain.ErrBotTurnBusy
	}
	defer s.releaseTurn(req.Home)
	if err := s.keepHomeAccount(req.Home, req.Account); err != nil {
		return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("record the account of %s: %v", req.Home, err).WithCause(err)
	}
	if req.Claimed != nil {
		defer req.Claimed()()
	}

	dir := filepath.Join(s.workspace, domain.BotsDir, req.Home)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("make %s: %v", dir, err).WithCause(err)
	}
	// A turn could swap its folder, or bots/, for a link elsewhere; the
	// runner then would lay out, reset and commit wherever that points.
	for _, path := range []string{filepath.Dir(dir), dir} {
		if info, err := os.Lstat(path); err != nil || !info.IsDir() {
			return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("%s is not a folder of its own; the person on this host can move it aside", path)
		}
	}

	env := req.Env(os.Environ())
	if req.HomeFiles != nil {
		if err := s.prepareHome(ctx, dir, *req.HomeFiles); err != nil {
			return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("lay out the home: %v", err).WithCause(err)
		}
		env = s.homeEnv(env, dir, req.Home, req.HomeFiles.Bot.ID, req.HomeFiles.TurnID)
	}

	if req.Tools && s.runner != "" {
		file, err := s.writeToolsConfig(req)
		if err != nil {
			return domain.BotTurnEnd{}, domain.ErrBotTurnStart.WithDetail("register the tools: %v", err).WithCause(err)
		}
		defer func() { _ = os.Remove(file) }()
		req.MCPConfig = file
		// A call may wait on a session for as long as the turn may run.
		env = append(env, "MCP_TOOL_TIMEOUT="+strconv.FormatInt(req.Timeout.Milliseconds(), 10))
	}

	end, err := s.launchTurn(ctx, req, program, dir, env, line)
	if err != nil {
		return domain.BotTurnEnd{}, err
	}
	if req.HomeFiles != nil {
		// The run has ended, so the home is the runner's again, whatever ended
		// the turn: a stop or a timeout still keeps what the turn wrote.
		commit, err := s.finishHome(context.WithoutCancel(ctx), dir, *req.HomeFiles)
		if err != nil {
			end.Stderr = strings.TrimSpace(end.Stderr + "\nthe home after the turn: " + err.Error())
		} else if commit != "" {
			end.Backup = homeBackup(dir, req.HomeFiles.Bot.ID, commit, domain.BotHomeCommitMessage(req.HomeFiles.TurnID))
			s.keepHome(req.Home)
			if req.Committed != nil {
				req.Committed(end.Backup)
			}
		}
	}
	return end, nil
}

// BotGuestDir is a guest's folder, under the bot's own in the runner's
// state: empty, outside the workspace and so outside the home.
const BotGuestDir = "guest"

// guestTurn runs a turn for someone other than the bot's owner: in an empty
// folder of the runner's beside the bot's git and jobs, never in the home,
// with no tools, MCP server, settings, CLAUDE.md or memory (`Args`, `Env`).
// It needs no `full` exec policy, as it has no shell; it lays out, commits
// and backs up nothing. It runs while the home is busy with a job's end or a
// write from Settings, which it never touches, but not beside another guest
// turn of the same bot.
func (s *Service) guestTurn(ctx context.Context, req domain.BotTurnRequest, line func(string)) (domain.BotTurnEnd, error) {
	req.HomeFiles, req.Tools, req.MCPConfig, req.Committed, req.Claimed = nil, false, "", nil, nil
	if s.botState == "" {
		return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("this runner keeps no bots' state")
	}
	if err := domain.CheckExecHome(req.Home); err != nil {
		return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("%v", err).WithCause(err)
	}
	program, err := s.turnAgent(ctx)
	if err != nil {
		return domain.BotTurnEnd{}, err
	}
	key := req.Home + "/" + BotGuestDir
	if !s.claimTurn(key) {
		return domain.BotTurnEnd{}, domain.ErrBotTurnBusy
	}
	defer s.releaseTurn(key)

	dir := filepath.Join(s.botState, req.Home, BotGuestDir)
	for _, path := range []string{s.botState, filepath.Dir(dir), dir} {
		if err := privateDir(path); err != nil {
			return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("make %s: %v", path, err).WithCause(err)
		}
		if info, err := os.Lstat(path); err != nil || !info.IsDir() {
			return domain.BotTurnEnd{}, domain.ErrBotTurnFolder.WithDetail("%s is not a folder of its own; the person on this host can move it aside", path)
		}
	}
	return s.launchTurn(ctx, req, program, dir, req.Env(os.Environ()), line)
}

// turnAgent is the Claude Code a turn runs, home or guest.
func (s *Service) turnAgent(ctx context.Context) (string, error) {
	program, err := s.agentPath(ctx, "claude")
	if err != nil || program == "" {
		return "", domain.ErrBotTurnNoAgent.WithDetail(
			"the person on this host can install it with `runner agents install claude`").WithCause(err)
	}
	return program, nil
}

// launchTurn starts one turn's Claude Code in dir, once the turn has its
// place: the system prompt in a file of the runner's for the run's length,
// the run's arguments from the request (a guest's leave out its tools and
// settings), and the run's end, or why it did not start.
func (s *Service) launchTurn(ctx context.Context, req domain.BotTurnRequest, program, dir string, env []string, line func(string)) (domain.BotTurnEnd, error) {
	promptFile := ""
	if req.SystemPrompt != "" {
		file, err := writePrompt(req.SystemPrompt)
		if err != nil {
			return domain.BotTurnEnd{}, domain.ErrBotTurnStart.WithDetail("write the system prompt: %v", err).WithCause(err)
		}
		defer func() { _ = os.Remove(file) }()
		promptFile = file
	}
	end, err := s.botTurns.Run(ctx, domain.BotTurnProcess{
		Program: program,
		Args:    req.Args(promptFile),
		Env:     env,
		Dir:     dir,
		Stdin:   req.Message,
		Timeout: req.Timeout,
	}, line)
	if err != nil {
		return domain.BotTurnEnd{}, domain.ErrBotTurnStart.WithDetail("%v", err).WithCause(err)
	}
	return end, nil
}

// turnClaimWait is how long a turn waits for a job's end or a Settings write
// to let its home go.
const turnClaimWait = 30 * time.Second

func (s *Service) claimTurn(home string) bool {
	s.turningMu.Lock()
	defer s.turningMu.Unlock()
	if s.turning[home] {
		return false
	}
	s.turning[home] = true
	return true
}

func (s *Service) releaseTurn(home string) {
	s.turningMu.Lock()
	defer s.turningMu.Unlock()
	delete(s.turning, home)
}

// writeToolsConfig writes the file that registers `runner mcp` with the run
// as the `oppenheimer` server, naming the home it asks for, and answers its
// path. Only the runner's account can read it.
func (s *Service) writeToolsConfig(req domain.BotTurnRequest) (string, error) {
	env := map[string]string{"OPPENHEIMER_BOT": req.Home, "OPPENHEIMER_SOCKET": s.socket}
	if req.HomeFiles != nil {
		env["OPPENHEIMER_BOT_ID"], env["OPPENHEIMER_BOT_TURN"] = req.HomeFiles.Bot.ID, req.HomeFiles.TurnID
	}
	config, err := json.Marshal(map[string]any{"mcpServers": map[string]any{
		domain.BotToolsServer: map[string]any{"type": "stdio", "command": s.runner, "args": []string{"mcp", "--bot", req.Home, "--socket", s.socket}, "env": env},
	}})
	if err != nil {
		return "", err
	}
	return writeTemp("oppenheimer-bot-tools-*.json", string(config))
}

// writePrompt keeps the system prompt in a file only the runner's account
// reads, for `--append-system-prompt-file`, so a long one never meets the
// kernel's limit on one argument.
func writePrompt(prompt string) (string, error) {
	return writeTemp("oppenheimer-bot-turn-*.md", prompt)
}

// writeTemp writes content to a new file of the runner's own, 0600, and answers its path.
func writeTemp(pattern, content string) (string, error) {
	file, err := os.CreateTemp("", pattern)
	if err != nil {
		return "", err
	}
	if _, err := file.WriteString(content); err != nil {
		_ = file.Close()
		_ = os.Remove(file.Name())
		return "", err
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(file.Name())
		return "", err
	}
	return file.Name(), nil
}
