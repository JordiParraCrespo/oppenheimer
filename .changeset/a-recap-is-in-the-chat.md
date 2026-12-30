---
"@oppenheimer/runner": patch
"@oppenheimer/web": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/design-system-web": patch
"@oppenheimer/translations": patch
---

A session's chat shows the recap Claude Code leaves when you have been away, and what a command it answered itself (`/recap`, `/cost`) printed. A turn that had ended no longer reads as still working after the session is opened again with a background task unfinished, and the time nobody worked stays out of its clock.
