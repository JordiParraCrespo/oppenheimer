---
'@oppenheimer/runner': patch
---

The runner keeps each session in a file of its own, so a damaged file costs at
most one session, and usually none: its copy in the old list restores it. The
old list is still written, so a runner that is rolled back finds its sessions.
A kept session comes back after a reboot whatever the host's clock did.

`runner sessions close --force` says when the branch could not be pushed,
instead of saying it was.
