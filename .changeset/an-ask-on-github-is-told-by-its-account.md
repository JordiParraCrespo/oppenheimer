---
"@oppenheimer/api": patch
---

A bot asked on GitHub knows its owner by their GitHub account instead of its login, so a renamed account keeps asking. An owner known only through the App on their personal account, with no connected account and no token of their own, has to connect GitHub again before their bots answer there, on a deployment with `GITHUB_USER_TOKEN_KEY` set.
