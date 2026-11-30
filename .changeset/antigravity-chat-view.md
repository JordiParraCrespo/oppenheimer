---
'@oppenheimer/runner': minor
'@oppenheimer/shared': patch
---

Add a session chat view for Antigravity (`agy`) by reading its `transcript_full.jsonl` conversation logs under `~/.gemini/antigravity-cli/brain/` via `cache/last_conversations.json` (with `conversation_summaries.db` as fallback).
