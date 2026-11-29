---
"@oppenheimer/api": patch
---

A bot follows a one-off instruction ("keep it brief for today's meeting")
without saving it as a preference, saves a standing one at the scope the
person gave it (meeting briefs, not every reply), and lets a later explicit
change replace it. The dream no longer turns a one-off into a preference or
lets a newer inferred note undo what the person said. Prompts only; the new
`pnpm eval:bot-memory-scope` checks the replies and the stored facts.
