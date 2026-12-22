---
"@oppenheimer/api": patch
"@oppenheimer/backend-agents": minor
"@oppenheimer/backend-core": patch
"@oppenheimer/backend-ddd": minor
"@oppenheimer/backend-email": patch
"@oppenheimer/backend-llm": patch
---

Operational logs that were prose are structured records with a fixed message, built by typed builders beside what logs them. An account's address, a mail's recipient and subject, a request's query string, a model provider's answer and a database error's parameters no longer reach the log, and a mail refused for rate is reported once, by the worker that holds the queue. `backend-agents` exports `completionFailureOf`, the kind of a failed completion without its words; the outbox's `logger` option is handed typed events instead of strings. A record logged with a stack keeps its own text as the line's `msg`, with the stack under `err`; the stack had taken its place.
