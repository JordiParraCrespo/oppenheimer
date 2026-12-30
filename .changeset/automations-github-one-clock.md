---
'@oppenheimer/api': patch
---

Handlers, listeners and jobs of automations and GitHub read the time from the injected
`Clock` and hand that instant on: to an automation, its revisions, its triggers, its runs, a routine's
webhook URL and a GitHub installation, for when each was made and last changed. A run
refused at launch, and the pause that follows, are dated by when the refusal came back.
A run listed with no creation time is an error, no longer a run of 1970.
