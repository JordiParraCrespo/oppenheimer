---
"@oppenheimer/web": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/frontend-web": patch
---

Five files of the console moved to the part that uses them, and what starts a
task's session in a host's home (`HOST_HOME`) comes from the package's root,
not from `/react`. Nothing changes on screen.
