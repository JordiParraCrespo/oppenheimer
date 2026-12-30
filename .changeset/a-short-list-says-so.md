---
"@oppenheimer/api": patch
---

A bot is told when a list of repositories or issues was cut short, so it no
longer says that a repository past the first 10,000 does not exist. A repository
past that point is found by its id: a bot can follow its pull requests, open and
comment on its issues, and be asked for from a comment there.
