---
"@oppenheimer/go-ws": patch
"@oppenheimer/runner": patch
---

The runner stops holding everything up for one slow thing. Terminal output
keeps flowing while a ping waits for its pong, a parent that ends with stuck
children no longer freezes the state of the other sessions, sessions are looked
at as soon as the runner starts instead of ten seconds later, the host's tools
are asked for their versions side by side, and an open Claude Code chat no
longer lists every project folder three times a second.
