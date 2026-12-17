---
"@oppenheimer/runner": patch
---

A message sent from an Antigravity session's chat no longer stays pending after
the person stopped agy with Escape. agy writes either a thinking-only CANCELED
step or nothing at all for a stopped answer, so the chat took the turn for one
still running and held every message after it in its queue. The runner now ends
that turn with the interruption Claude Code and Codex already send: at once for
a CANCELED step, and, for a prompt with no step, once the transcript is quiet
and agy's summary row (`conversation_summaries.db`) says it is idle.
