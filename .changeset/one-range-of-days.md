---
"@oppenheimer/shared": minor
"@oppenheimer/api": patch
"@oppenheimer/web": patch
---

The queries of Analytics and of Plan's stats over a range of days compose `zonedDateRangeFields` with `dateRangeOfAtMost(maxDays)`, instead of writing the ends, the zone and the two checks each time. The calendar's take their ends from `dateRangeFields`, and the API still checks their range. `planStatsDays` is now `calendarDaysCovered` in `@oppenheimer/shared/time`. A period picked in Analytics or in the runs list is cut to its longest by one `lastCalendarDaysOf`. What each route accepts and refuses does not change; a request with a malformed day no longer gets the extra `from` error of the length check.
