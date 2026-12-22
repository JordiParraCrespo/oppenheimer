---
"@oppenheimer/api": patch
"@oppenheimer/backend-agents": minor
"@oppenheimer/backend-core": minor
"@oppenheimer/backend-ddd": minor
"@oppenheimer/backend-email": patch
"@oppenheimer/backend-llm": patch
---

Operational logs that were prose are structured records with a fixed message, built by typed builders beside what logs them. An account's address, a mail's recipient and subject, a request's query string, a model provider's answer and a database error's parameters no longer reach the log in production, and a mail refused for rate is reported once, by the worker that holds the queue. `backend-agents` exports `completionFailureOf`, the kind of a failed completion without its words; the outbox's `logger` option is handed typed events instead of strings. A record logged with a stack keeps its own text as the line's `msg`, with the stack under `err`; the stack had taken its place. A caught error is logged through `loggedError` and `loggedStack` (`backend-ddd`, also exported by `backend-core`): 500 characters of message and 8,000 of stack at most, a database error whose message can quote a value named by its SQLSTATE, and a model provider's failure by its kind. An error whose message quotes private text says what a log may hold in `logText()`, which `LlmError` and `BotCompletionError` do.
