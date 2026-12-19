---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/backend-agents": minor
"@oppenheimer/api-client": minor
"@oppenheimer/runner": minor
---

A bot set to run on its host (`runtime: "host"`, through `PATCH /v1/bots/:id`) answers its owner as Claude Code in its own folder on its home host: the runner link carries the turn, its streamed output, its end and Stop; the runner runs it only in `full` exec mode, one turn per bot at a time; each chat resumes its own Claude Code conversation there. A contact's turn stays in the API.
