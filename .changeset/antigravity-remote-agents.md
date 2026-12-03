---
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/frontend-consumer": minor
---

An Antigravity session on a host can run on Google's Remote Agents: the
**Google cloud** chip in New session starts `agy --remote-agent
--project=<the session's project>`, so the agent works in Google's cloud on
the owner's Google AI Pro or Ultra plan with the session's terminal as its
client. The create carries `launch.remote`, the session keeps the remote
project (`launch.remoteProject`), and a runner that does not announce
`session.remote` is refused with `SESSIONS_065`.
