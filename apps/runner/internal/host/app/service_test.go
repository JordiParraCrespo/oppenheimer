package app_test

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/adapters/fake"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/app"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/host/domain"
	"github.com/jordiparracrespo/oppenheimer/packages/go/core/problem"
)

func service(p *fake.Prober) *app.Service {
	return app.New(app.Options{Prober: p, WorkspaceRoot: "/home/jordi/oppenheimer", Version: "1.2.3"})
}

func TestCollectReportsTheInventory(t *testing.T) {
	facts, err := service(fake.New()).Collect(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if facts.Platform != domain.PlatformUbuntu || facts.RunnerVersion != "1.2.3" {
		t.Fatalf("facts = %+v", facts)
	}
	git, ok := facts.Tool(domain.ToolGit)
	if !ok || !git.Found() || !git.Required {
		t.Fatalf("git = %+v", git)
	}
}

// Which claude.ai account the host's `claude` is signed in as rides the
// inventory, so the console can say which account a host's cloud session
// runs on.
func TestCollectReportsTheClaudeAccount(t *testing.T) {
	svc := app.New(app.Options{
		Prober: fake.New(), WorkspaceRoot: "/home/jordi/oppenheimer", Version: "1.2.3",
		ClaudeAccount: func() string { return "ana@example.com" },
	})
	facts, err := svc.Collect(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if facts.ClaudeAccount != "ana@example.com" {
		t.Fatalf("ClaudeAccount = %q", facts.ClaudeAccount)
	}
	if facts, _ := service(fake.New()).Collect(context.Background()); facts.ClaudeAccount != "" {
		t.Fatalf("with no reader, ClaudeAccount = %q, want none", facts.ClaudeAccount)
	}
}

// slowProber is a machine whose every tool takes the longest a version call
// may.
type slowProber struct{ *fake.Prober }

const slowProbe = time.Second

func (p slowProber) Tool(ctx context.Context, name string) domain.Tool {
	time.Sleep(slowProbe)
	return p.Prober.Tool(ctx, name)
}

// The control plane gives a runner ten seconds to say hello, and the hello
// carries the inventory: slow tools are asked side by side, and still
// reported in the catalog's order.
func TestCollectDoesNotAskSlowToolsOneAfterAnother(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		svc := app.New(app.Options{Prober: slowProber{fake.New()}, WorkspaceRoot: "/home/jordi/oppenheimer"})
		began := time.Now()
		facts, err := svc.Collect(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		if took := time.Since(began); took > 5*slowProbe {
			t.Errorf("%d tools of %s each took %s", len(domain.ProbedTools), slowProbe, took)
		}
		var names []string
		for _, tool := range facts.Tools {
			names = append(names, tool.Name)
		}
		if !slices.Equal(names, domain.ProbedTools) {
			t.Errorf("tools = %v, want %v", names, domain.ProbedTools)
		}
	})
}

func TestCollectReportsAMissingAgentWithoutFailing(t *testing.T) {
	// `claude` is not installed: a fact for the UI, never a refusal.
	facts, err := service(fake.New()).Collect(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	claude, ok := facts.Tool(domain.ToolClaude)
	if !ok || claude.Found() || claude.Required {
		t.Fatalf("claude = %+v, want present in the inventory, not found, not required", claude)
	}
	if err := facts.Validate(); err != nil {
		t.Fatalf("a host without the agent is still usable: %v", err)
	}
}

func TestPreflightRefusesRootFirst(t *testing.T) {
	p := fake.New()
	p.Root = true
	p.PlatformName = domain.PlatformLinuxOther // also unsupported; root still wins

	_, err := service(p).Preflight(context.Background())

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "HOST_002" {
		t.Fatalf("err = %v, want HOST_002", err)
	}
}

func TestPreflightRefusesAnUnsupportedPlatformByName(t *testing.T) {
	p := fake.New()
	p.PlatformName = domain.PlatformLinuxOther

	_, err := service(p).Preflight(context.Background())

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "HOST_001" {
		t.Fatalf("err = %v, want HOST_001", err)
	}
	if !strings.Contains(prob.Detail, domain.SupportedPlatforms()) {
		t.Fatalf("detail = %q, want the list of supported platforms", prob.Detail)
	}
}

func TestPreflightNamesTheCommandThatInstallsAMissingTool(t *testing.T) {
	for _, tc := range []struct {
		platform domain.Platform
		want     string
	}{
		{domain.PlatformUbuntu, "sudo apt-get install -y tmux"},
		{domain.PlatformDebian, "sudo apt-get install -y tmux"},
		{domain.PlatformMacOS, "brew install tmux"},
	} {
		t.Run(string(tc.platform), func(t *testing.T) {
			p := fake.New()
			p.PlatformName = tc.platform
			delete(p.Tools, domain.ToolTmux)

			_, err := service(p).Preflight(context.Background())

			var prob *problem.Error
			if !errors.As(err, &prob) || prob.Code != "HOST_003" {
				t.Fatalf("err = %v, want HOST_003", err)
			}
			if !strings.Contains(prob.Detail, tc.want) {
				t.Fatalf("detail = %q, want it to name %q", prob.Detail, tc.want)
			}
		})
	}
}

func TestPreflightReportsDiskPressureBeforeASessionFails(t *testing.T) {
	p := fake.New()
	p.Free = domain.DiskFloor - 1

	_, err := service(p).Preflight(context.Background())

	var prob *problem.Error
	if !errors.As(err, &prob) || prob.Code != "HOST_004" {
		t.Fatalf("err = %v, want HOST_004", err)
	}
}

func TestPreflightProbesAfreshWhereCollectMayUseTheCache(t *testing.T) {
	p := fake.New()
	svc := service(p)

	if _, err := svc.Collect(context.Background()); err != nil {
		t.Fatal(err)
	}
	if slices.Contains(p.Calls, "invalidate") {
		t.Fatalf("calls = %v: a plain collect keeps the cache", p.Calls)
	}
	p.Calls = nil
	if _, err := svc.Preflight(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(p.Calls) < 2 || p.Calls[0] != "invalidate" || !strings.HasPrefix(p.Calls[1], "tool:") {
		t.Fatalf("calls = %v, want the cache dropped before the tools are probed", p.Calls)
	}
}
