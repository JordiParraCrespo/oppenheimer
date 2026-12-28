---
"@oppenheimer/runner": patch
---

A session starts when the person's own `post-checkout` hook fails: git had checked out every file, and its own commands keep them too. The hook's words go to the runner's log. The checkouts a killed runner left behind are also ended when git's path has a space.
