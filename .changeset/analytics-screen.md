---
"@oppenheimer/web": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/translations": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/api": minor
---

Analytics is a rail item: over today, 7, 30 or 90 days, your attended and
open time, what the agents' tokens would cost at API prices, how far they
moved the plan's weekly and 5-hour windows, their tool calls, time and
tokens by day, the models and tools they used, and where it went by
project, task or session, each against the range before. `formatUsd` and
the stats chart helpers move to the platform kit, with a new
`formatWorkTime`, and the stat card's change line (`StatChange`), the token chart's model lines
(`modelSeriesOf`) and `formatPoints` are shared by both screens.
A line or area chart with more than eight points labels an evenly spaced
subset of them, ending on the last.
A chart of a single point keeps its dots on, so a one-day range shows its values.
It opens on four large figures, then the last 52 weeks as a grid of dots
with the longest and current streaks and a bar per week, the busiest
models ranked with their agent's mark beside a share-of-tokens ring, and a
dial of the hour the agents write the most messages in. The analytics read
answers `messagesByHour`, and the design system gains `ActivityGrid`,
`HourDial` and `WeekBars`.
