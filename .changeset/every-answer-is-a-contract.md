---
"@oppenheimer/api-contracts": minor
"@oppenheimer/backend-core": minor
"@oppenheimer/shared": patch
"@oppenheimer/api": patch
---

The answers of `sessions` and `bots-chat` are Zod schemas in `@oppenheimer/api-contracts` too, so no response class is written by hand any more. The generated client does not change. `SESSION_AGENT_REPORT_PROGRESS_MAX` is exported from `@oppenheimer/shared`. `@oppenheimer/backend-core` no longer exports `PaginatedResponseDto` and `nullableEnum`, which only those classes used: a page is `pageSchema` from `@oppenheimer/api-contracts/common`.
