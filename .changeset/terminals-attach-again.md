---
"@oppenheimer/shared": patch
"@oppenheimer/api": patch
"@oppenheimer/runner": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
---

A terminal whose host closed only its attachment (its keys queued up, a bug ended it, its tmux client died) attaches again by itself instead of staying dead until the page is reloaded. The runner says which it is (`attachment.closed` with `reattach`).
