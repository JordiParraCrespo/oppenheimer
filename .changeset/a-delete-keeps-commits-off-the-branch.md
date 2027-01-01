---
"@oppenheimer/runner": patch
---

Deleting a session no longer loses the commits it stands on. When its worktree is
on a detached HEAD or on another branch, with commits that neither the session's
branch nor the remote has, the delete stops and the worktree is kept, as it
already was for changes that were not committed.
