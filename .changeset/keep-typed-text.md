---
"@oppenheimer/backend-core": minor
"@oppenheimer/api": patch
---

Text people type is stored as typed: `SanitizePipe` no longer removes `<…>` spans and stray angle brackets from request bodies, queries and route parameters, which changed passwords, tasks and messages to agents without a word. It now only drops the characters Postgres refuses (NUL, lone surrogate halves), which answered a 500, and leaves passwords untouched. `@KeepsMarkup()` is gone: every body keeps its markup.
