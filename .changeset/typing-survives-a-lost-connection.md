---
"@oppenheimer/shared": minor
"@oppenheimer/api": patch
"@oppenheimer/runner": minor
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
---

Keys typed as a terminal's connection drops are no longer lost. The runner counts what each browser typed into the pane (`attachment.input.received`), and on reconnect the console sends exactly the rest: what the drop swallowed and what was typed until the terminal was back. Typing older than 30 seconds is dropped, and so is what was already sent to a runner that restarted, since nobody can say whether it arrived.
