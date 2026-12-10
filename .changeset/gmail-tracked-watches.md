---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": minor
---

A Gmail routine trigger can follow items by state (`track`): it catches up once on a bounded window after a first watch, a re-enable or a history gap, as one wake of the items' current states, and afterwards wakes only when an item's state changes, so a reminder repeating a state stays quiet. Every other mail watch still starts from now.
