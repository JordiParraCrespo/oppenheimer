---
'@oppenheimer/api': patch
---

The API reference names the failures that fourteen routes already answered with:
a bad `cursor` on the paged lists of sessions, tokens, invitations, workspaces
and flag segments, and the account, role, grant or token that is gone by the
time it is read back. Fifteen more paged lists name `VALIDATION_FAILED` beside
`GENERIC.ARGUMENT_INVALID`: what a `limit` or a filter out of range answers.

Seven more routes name the 400 their query or body can get: a session's log and
transcript, the automations, routines, runs and run history, and sending a bot a
message.

A GitHub token or a model provider key stored under a sealing key that was since
replaced no longer answers a 500. Checking such a token answers `GITHUB_018`, and
a read passes over it for another token of yours, or answers `GITHUB_023`; the token
is left as it is. A bot's turn passes over such a key for the provider's next one, or
fails with `BOTS_013`. A routine's run on a Slack message that was already waiting
when the key was replaced is skipped and its routine paused as one that lost its access,
instead of being tried again as a fault; no later message starts one until the app is
connected again, and a paused routine is also turned back on by its owner.
