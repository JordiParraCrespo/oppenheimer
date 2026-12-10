---
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/web": patch
---

A session chat's turn clock leaves out the time the turn sat settled before the
host woke its agent. "Working for" and "Worked for" now count only the time the
agent worked, not the hours between a reply and the review that woke it.
