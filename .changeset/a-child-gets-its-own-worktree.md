---
"@oppenheimer/api": minor
"@oppenheimer/runner": minor
"@oppenheimer/shared": minor
---

A child session gets a worktree of its own by default. `runner sessions run`
(and the `start_session` tool) cuts the child's branch from the commit its
parent's HEAD is at, in a worktree beside the parent's, instead of running it
in the parent's folder: the two agents no longer write over each other's
files, and the child starts from the parent's unpushed commits. `--here`
keeps the old shared folder, `--base` cuts from a branch on origin. The
commit travels as `startCommit` on `session.spawn` and on `session.create`'s
checkout, and is kept on `session_checkout` so a create sent again cuts from
it too.
