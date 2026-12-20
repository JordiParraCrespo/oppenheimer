---
"@oppenheimer/frontend-web": minor
"@oppenheimer/web": patch
"@oppenheimer/translations": patch
---

The sidebar's Deleted sessions read their next page when the reader scrolls
to the foot of the list, with no Load more button. `LoadMoreOnReach` is the
kit's foot for a list read that way: it says the page is on its way, and a
failed page waits for Try again.
