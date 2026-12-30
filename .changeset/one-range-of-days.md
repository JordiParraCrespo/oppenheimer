---
"@oppenheimer/shared": minor
"@oppenheimer/web": patch
---

A query over a range of days composes `dateRangeFields` or `zonedDateRangeFields` with `dateRangeOfAtMost(maxDays)`, instead of writing the ends, the zone and the two checks each time. `planStatsDays` is now `calendarDaysCovered` in `@oppenheimer/shared/time`. What each route accepts and refuses does not change.
