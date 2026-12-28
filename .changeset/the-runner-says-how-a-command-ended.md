---
'@oppenheimer/runner': patch
'@oppenheimer/go-core': minor
---

The runner's log says how each command from the console ended and how long it
took. A bug met by one command fails that command instead of stopping the whole
runner. When the runner does crash, what happened is kept in
`~/.oppenheimer/log/crash-<time>.txt`, and its logs no longer grow without end:
three files of 10 MB each.
