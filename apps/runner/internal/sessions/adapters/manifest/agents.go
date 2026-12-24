package manifest

import (
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/antigravity"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/codex"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/grok"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/hermes"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/opencode"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/qwen"
	"github.com/jordiparracrespo/oppenheimer/apps/runner/internal/sessions/adapters/agents/zcode"
)

// agentScreens is the manifest of each agent that has a folder under
// `adapters/agents`, by the file it is in.
func agentScreens() map[string][]byte {
	return map[string][]byte{
		"antigravity/screen.json": antigravity.Screen,
		"codex/screen.json":       codex.Screen,
		"grok/screen.json":        grok.Screen,
		"hermes/screen.json":      hermes.Screen,
		"opencode/screen.json":    opencode.Screen,
		"qwen/screen.json":        qwen.Screen,
		"zcode/screen.json":       zcode.Screen,
	}
}
