---
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/runner": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": minor
---

A bot that works on its host can start a job with `opp job start` that outlives its turn: the runner runs it, publishes what it made on success, commits it, and the bot is woken in the same conversation with how it ended.
