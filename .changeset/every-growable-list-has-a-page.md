---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/cli": patch
"@oppenheimer/mcp": minor
---

Every list that answered a bare array of any length is also served a page at a
time, at the same path with `/page`: approvals, notices, Inbox marks, a bot's
memory, Slack apps, calendar events, sessions, invitations, organizations,
workspaces, API tokens, flag segments, roles, GitHub tokens and installations,
hosts and pairing tokens walk by `limit` and `cursor`; the repositories a
person's GitHub tokens or a cloud vendor reach page by `page` and `limit`. Each
says its `total`, in one order with no ties, and past the 50, 100 or 1,000 rows
the array stops at. The arrays answer as before. The console, the phone and
`opp` read the pages, so nothing past an old cut is missing from them, and the
MCP server's `list_hosts` pages when it is given `limit` or `cursor`.
