---
"@oppenheimer/backend-core": minor
"@oppenheimer/backend-ddd": patch
"@oppenheimer/api": patch
"@oppenheimer/backend-llm": patch
"@oppenheimer/http-client": patch
---

Every call the API makes to GitHub, Google, Cursor, Slack, ChatGPT sign-in,
Google Places and the weather providers now has one deadline that covers the
body, a cap on how much of it is read, and an in-flight slot held until it is
in (`fetchUpstream`). An answer cut off half-way is the integration's own
"unavailable" problem instead of a 500, a stopped bot turn leaves the queue
without spending the provider's budget, and a `Retry-After` too large for a
date no longer pauses an integration for good. A model provider's answer is
bounded too, and a dropped connection reads as `network`.

These clients, and the one `opp` and the MCP server call the API through, end a
stalled answer at the deadline themselves: Node's `fetch` can let go of its
abort signal once the headers are in.

A cloud session's launch whose answer was lost is retried under the same agent
id and picks up the agent Cursor already started, where each retry used to
start another one. What cut an answer off is kept as the error's cause, so the
log says whether it was the deadline or the connection; a logged error and its
causes are bounded, and a value a database error quotes is left out. An automation run
that already asked Cursor is launched again as it was then, though the
automation was edited or moved to a host in between.
