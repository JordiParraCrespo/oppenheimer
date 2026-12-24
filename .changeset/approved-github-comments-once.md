---
"@oppenheimer/api": patch
---

A GitHub comment you approve on a bot's card is sent at most once. Before, a worker that stopped after GitHub took the comment and before the result was saved posted it again on the queue's retry. The comment is now claimed on the approval before it is sent (a new nullable column on `bot_approval`), so a retry never sends it again. When nobody can tell whether GitHub took it, the card ends as failed and says the comment may already be there, and the bot is told to look before it asks you to post it. Two approvals of the same words still post two comments.
