---
"@oppenheimer/runner": patch
---

An update counts as healthy only once the new runner has held its connection to the control plane for a minute, and goes back to the version before when the control plane refuses it. An update waits for commands from the console, a pin set while the runner runs holds at once, and a runner that restarts itself no longer reports the update as failed.
