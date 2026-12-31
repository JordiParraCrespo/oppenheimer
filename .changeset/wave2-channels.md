---
'@oppenheimer/api': patch
---

The API reference names more of the failures a client can meet on the Calendar,
Gmail, Inbox, Slack and WhatsApp routes: a list's bad cursor or limit, an account,
event, report or mark removed while its request ran, and WhatsApp's limit on owner
codes.
Their codes and statuses are the ones the routes already answered.

A mail a bot sends, now or at its time, is recorded as failed only when nothing went
out. One Gmail did not answer, or answered with a fault of its own, may have gone: it
stays unconfirmed, so nobody sends it a second time. For a mail sent now the bot is told
so (`MAIL_015`, not `MAIL_007`); a scheduled one is listed as never confirmed, and its
message is no longer kept. The same holds when Gmail took
it and saving that goes wrong, and the rest of a scheduled batch still goes.
A Slack app made before its manifest asked for reactions or for reading channels stays
connected when Slack refuses one of those. A refused token, or an app without the scope
to post its answers, still marks it revoked.
On a server whose `SLACK_TOKEN_KEY` was taken away, an app's events, answers and
channel checks say so (`SLACK_003`, 503) instead of an internal error. Where the key was
replaced they say that the app is not connected (`SLACK_001`, 404) until it is connected
again.
