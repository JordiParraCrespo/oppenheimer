---
"@oppenheimer/frontend-web": patch
"@oppenheimer/design-system-web": patch
---

A read that answers within 300ms no longer flashes its loading placeholder:
`QueryState.Pending` holds the placeholder's space invisibly for
`--delay-placeholder` (the new `reveal-late` utility), then shows it.
