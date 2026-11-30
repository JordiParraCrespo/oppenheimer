---
"@oppenheimer/web": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/translations": patch
---

A task's Start session offers New session's launch pickers: the branch the worktree starts from, the permission level and the effort. The pickers move into the web kit's `launch` concern, so both dialogs draw the same ones. Their copy moves to `common.launch`, and a branch list that fails to load says so with a row that asks again (`useRepositoryBranchesFor` now returns `error` and `retry`).
