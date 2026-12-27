---
'@oppenheimer/runner': patch
---

`runner sessions create`, `restart`, `close` and `window`, `unpair` and
`uninstall` now go through the running runner instead of changing the sessions
beside it. The runner knows a session made from a shell at once, and the
console sees one closed there as closed. With no runner running, the commands
do the work themselves, one at a time.
