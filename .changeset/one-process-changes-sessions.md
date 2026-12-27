---
'@oppenheimer/runner': patch
---

`runner sessions create`, `restart`, `close` and `window`, `unpair` and
`uninstall` now go through the running runner instead of changing the sessions
beside it. The runner knows a session made from a shell at once, and the
console sees one closed there as closed. Git still uses the shell's own
ssh-agent; the agent started is now the one on the runner's `PATH`, as it is
from the console. With no runner running, the commands
do the work themselves, one at a time.
