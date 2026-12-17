---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/api-client": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
"@oppenheimer/design-system-web": minor
---

The automations runs list takes the same period picker as Analytics: Today,
Yesterday, 7 and 30 days, or any days up to 90 in its calendar. `GET
/v1/automation-runs` takes `from`, `to` and `timeZone` (calendar days, which
win over `window`). `DateRangePicker` gains `size="sm"` and `dirty`, a filter
row's token; project Stats uses its compact trigger.
