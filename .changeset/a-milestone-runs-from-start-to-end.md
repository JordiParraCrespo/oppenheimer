---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/web": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/api-client": minor
"@oppenheimer/translations": minor
---

A milestone has a start and an end: an optional `startDate` beside
`targetDate`, which is its end. When both are set the start is on or before
the end; the API refuses otherwise. Edit milestone asks for Start and End,
and the Milestones timeline draws a band from a milestone's start day to its
diamond.
