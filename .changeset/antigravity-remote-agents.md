---
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/frontend-consumer": minor
---

Antigravity is a third cloud a host starts, beside Claude Code's and Codex's:
New session's Cloud lists it, and a host whose runner names
`session.cloud.antigravity` opens the task in Google's Remote Agents with its
own signed-in `agy --remote-agent --project=<the session's project>`, on the
owner's Google AI Pro or Ultra plan. The session keeps the remote project
(`launch.remoteProject`), hosts report `startsAntigravityCloudSessions`, and
the runner fails a start with `SESS_024`, or `SESS_025` when `agy` is not
signed in.
