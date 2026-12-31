---
'@oppenheimer/api': patch
---

The API reference names the failures that fourteen routes already answered with:
a bad `cursor` on the paged lists of sessions, tokens, invitations, workspaces
and flag segments, and the account, role, grant or token that is gone by the
time it is read back. Fifteen more paged lists name `VALIDATION_FAILED` beside
`GENERIC.ARGUMENT_INVALID`: what a `limit` or a filter out of range answers.
