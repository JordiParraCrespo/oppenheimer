---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/backend-agents": minor
"@oppenheimer/runner": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
---

A bot set to work on its home host has a home there: `<workspace>/bots/<bot-id>/`,
laid out and kept by the runner. Each turn the API sends its manual
(`AGENTS.md`, with `CLAUDE.md` linked to it), `USER.md` (About you and what
every bot knows) and, for a new home, its `SOUL.md`, `INSTRUCTIONS.md` and
`MEMORY.md`. The runner writes them, keeps the folders, links the bot's skills
for Claude Code, files an old command folder's leftovers under
`files/from-commands/`, and commits the home's own files after each turn to a
git history outside it. Settings → Home host gains Where it works: In
Oppenheimer, or In its home on its home host. `RadioGroupItem` takes
`disabled`.
