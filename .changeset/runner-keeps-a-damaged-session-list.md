---
"@oppenheimer/runner": patch
"@oppenheimer/go-core": minor
---

A crash or a power cut no longer loses the runner's session list. The list is flushed to disk before it replaces the old one, and a damaged one is set aside as `sessions.json.damaged-<time>` instead of being read as empty and written over. Every other file the runner keeps is written the same way, through the new `atomicfile`; `retry` holds the backoff its reconnects share, and `wiretext.FitBytes` cuts to a byte bound without splitting a character.
