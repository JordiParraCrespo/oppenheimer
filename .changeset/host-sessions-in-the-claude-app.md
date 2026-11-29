---
"@oppenheimer/runner": minor
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/translations": minor
---

Host sessions in the Claude app. Settings, Agents has **Show sessions in the
Claude app**, one switch for the account (`PUT /v1/profile/claude-remote-control`,
`claude-app:write`, a sensitive scope of its own). While it is on, every host of the account starts its Claude Code
sessions with Claude Code's own Remote Control, so they also open in the Claude
app and on claude.ai/code under the account the host's `claude` is signed in
as. The control plane sends it to each host on `host.settings.set` at its hello
and when it changes; a host whose `claude` has no `--remote-control` refuses it
(`REMOTE_001`). Off by default; a session takes it at its next start or
restart, and `runner remote-control` shows what the host was sent.
