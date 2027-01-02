---
"@oppenheimer/runner": patch
---

On a machine paired with two accounts, a bot's Oppenheimer tools are asked on the link its turn came on, and a job's end is told to the account whose bot started it. Before, the tools of every account but the last one connected were refused as if the turn had ended, and a job's end could go to the other account, so the bot waiting for it was not woken.
