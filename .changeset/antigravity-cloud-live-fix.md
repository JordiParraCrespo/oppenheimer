---
"@oppenheimer/runner": patch
"@oppenheimer/web": patch
"@oppenheimer/translations": patch
---

Fix live Antigravity cloud starts on `agy` 1.5.x and clean up cloud session provisioning steps: pass `--settings {"trustedWorkspaces":[...]}` so `agy` does not block on the scratch directory trust prompt, ignore the pre-auth startup splash once the remote workspace opens so signed-in hosts do not fail with `SESS_025`, space Ctrl+D exit writes and fail fast on first-run setup prompts, and omit clone/branch steps (and replace "Launching in tmux…") on cloud sessions that skip checkout.
