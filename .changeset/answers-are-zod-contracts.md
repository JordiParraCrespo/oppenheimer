---
"@oppenheimer/api-contracts": minor
"@oppenheimer/shared": minor
"@oppenheimer/api": patch
---

What the API answers is described by Zod schemas in the new `@oppenheimer/api-contracts`, one folder for each module, and the response classes, the OpenAPI document and the generated client come from them. `sessions` and `bots-chat` still have hand-written classes. The generated client's types do not change; the document gains the patterns of ids and instants, the bounds of integers and the `date` format of a calendar day. `@oppenheimer/shared/schemas/scalars` is a public path, and `PULL_REQUEST_MERGE_BLOCKERS`, `AUTOMATION_STATUSES` and `TOOL_RANKED_ROWS` are exported.
