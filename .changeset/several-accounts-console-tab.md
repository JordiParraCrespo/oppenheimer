---
"@oppenheimer/web": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/translations": minor
"@oppenheimer/api-client": minor
---

A console tab acts as one of the accounts signed in on the device, kept in the
tab and sent on every request (`X-Oppenheimer-Account`, `?account=` on the live
streams). Switching cancels and clears the cache and lands on Sessions; an
answer asked as the previous account is dropped. Device-local state (drafts,
marks, orders, the persisted cache) is kept per account, and a lint rule refuses
the browser's storage outside the account-scoped store. Log out signs out of
the tab's account only; a sign-out in another tab moves this tab to another
account and says which.
