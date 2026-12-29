---
"@oppenheimer/runner": minor
---

An image sent to Codex, Grok, Qwen Code or OpenCode stays a picture in the session's chat once the agent has it, as it does with Claude Code. The runner makes the small preview from the bytes the agent keeps in its own transcript; an image kept only by an address or a path is still named "1 file attached", and never fetched. Codex messages whose images came by path now count them.
