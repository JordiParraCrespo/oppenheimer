---
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
"@oppenheimer/design-system-web": minor
---

Analytics' period is one compact date range picker: Today, Yesterday and the
7, 30 and 90 days are its presets, and its calendar picks any days, up to 90.
Picked days live in the address and every tab but GitHub reads them; GitHub
offers its four ranges without a calendar. `DateRangePicker` gains `compact`
(the trigger names the period once) and `calendar={false}` (presets alone).
