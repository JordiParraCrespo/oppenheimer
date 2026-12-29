---
"@oppenheimer/runner": patch
"@oppenheimer/go-core": minor
---

A bug in one of the runner's background jobs ends that job, or the one terminal or link it served, instead of the whole runner. A runner that is stuck, while starting or with no link to the control plane, ends itself after five minutes so the service manager starts it again, and says so in the next start's log and in `runner doctor`.
