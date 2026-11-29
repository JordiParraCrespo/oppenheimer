---
"@oppenheimer/api": minor
---

One `SECRETS_MASTER_KEY` stands in for the six sealing keys. Each area
(bots' provider keys, the calendar, Gmail, Cloud agents, Slack, GitHub user
tokens) gets a key of its own derived from it with HKDF-SHA256; an area's own
variable, when set, still wins, so a deployment that set one keeps every
secret sealed under it. The dev deployment's `setup` generates one, which
turns on the four areas it had no key for.
