---
"@oppenheimer/web": patch
"@oppenheimer/frontend-consumer": patch
---

Clicking a repository again in Watch repositories while its first change is
still being saved keeps the last click on screen, where the first answer used
to flip the row back. One repository's changes are sent one at a time, in the
order clicked, so the API ends on the last one; a refused change puts back what
the API last confirmed, and one still waiting when the tab switches account is not
sent.
