---
"@oppenheimer/web": patch
"@oppenheimer/frontend-web": patch
"@oppenheimer/frontend-consumer": patch
---

An edit form left open no longer puts back what someone else saved meanwhile, or loses what you were typing when the item changes. Tasks, milestones, calendar events, bot skills, the profile card and the voice settings send only what you changed; an automation changed since you opened its editor refuses the save and says so.
