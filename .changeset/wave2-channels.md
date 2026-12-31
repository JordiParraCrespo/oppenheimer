---
'@oppenheimer/api': patch
---

The API reference names more of the failures a client can meet on the Calendar,
Gmail, Inbox, Slack and WhatsApp routes: a list's bad cursor or limit, an account,
event, report or mark removed while its request ran, and WhatsApp's limit on owner
codes.
Their codes and statuses are the ones the routes already answered.

A scheduled mail that Gmail took is no longer reported as failed when saving that
goes wrong, so nobody sends it a second time, and the rest of the batch still goes.
A Slack app made before its manifest asked for a scope stays connected when Slack
refuses a call for that scope: only a token that no longer works marks it revoked.
On a server whose `SLACK_TOKEN_KEY` was taken away, an app's events, answers and
channel checks say so (`SLACK_003`, 503) instead of an internal error.
