---
"@oppenheimer/api": patch
---

The API's modules no longer import each other in circles: each relay adapter is
bound by the module that owns its port, mail and Slack ask the inbound-events
hub what routines watch, and grant principals are read through a repository.
Nothing a client sees changes.
