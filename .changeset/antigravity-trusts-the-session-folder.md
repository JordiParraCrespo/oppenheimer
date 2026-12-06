---
"@oppenheimer/runner": patch
---

An Antigravity session no longer opens on "Do you trust the contents of this project?": the runner adds the session's folder to `trustedWorkspaces` in `~/.gemini/antigravity-cli/settings.json` before agy starts, as it already does for Claude Code and Codex, and keeps every other setting in the file.
