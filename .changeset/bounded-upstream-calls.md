---
"@oppenheimer/backend-core": minor
"@oppenheimer/api": patch
"@oppenheimer/backend-llm": patch
---

Every call the API makes to GitHub, Google, Cursor, Slack, ChatGPT sign-in,
Google Places and the weather providers now has one deadline that covers the
body, a cap on how much of it is read, and an in-flight slot held until it is
in (`fetchUpstream`). An answer cut off half-way is the integration's own
"unavailable" problem instead of a 500, a stopped bot turn leaves the queue
without spending the provider's budget, and a `Retry-After` too large for a
date no longer pauses an integration for good. A model provider's answer is
bounded too, and a dropped connection reads as `network`.
