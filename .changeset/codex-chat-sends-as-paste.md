---
"@oppenheimer/shared": patch
---

A message sent to a Codex session reaches Codex again. Codex reads an Enter
that comes within 120 ms of a burst of typed keys as a newline inside a paste
(its TUI's paste-burst detection), and the chat typed a message as keys with
its Enter 60 ms later, so the message sat in Codex's prompt unsent. Codex's
catalog entry now sets `input.bracketed`, so every message to it goes as a
bracketed paste, a single line too: from the console's chat, the phone's, and
a prompt or wake the API types (`opp`, MCP, bots). An explicit paste clears
Codex's paste window, so the Enter after it sends.
