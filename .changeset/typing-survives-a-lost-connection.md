---
"@oppenheimer/shared": minor
"@oppenheimer/api": patch
"@oppenheimer/runner": minor
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
---

Keys typed as a terminal's connection drops are no longer lost. The runner counts what each browser typed into the pane (`attachment.input.received`), and on reconnect the console sends exactly the rest: what the drop swallowed and what was typed until the terminal was back. All of it is sent or none: typing whose first key is older than 30 seconds is dropped, and so is what follows keys the runner cannot account for because it restarted or does not count. A paste over 64 KB no longer closes the terminal's connection.
