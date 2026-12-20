---
'@oppenheimer/api': patch
'@oppenheimer/frontend-consumer': patch
---

The board's project and milestone filter is applied in one place for a column's page and the header counts, and where a written card goes in each column the client holds is decided by one pure step, `placementIn`, instead of a nest of flags in the loop that writes it.
