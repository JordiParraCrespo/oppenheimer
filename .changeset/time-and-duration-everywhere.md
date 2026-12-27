---
"@oppenheimer/api": patch
"@oppenheimer/web": patch
"@oppenheimer/mobile": patch
"@oppenheimer/mcp": patch
"@oppenheimer/extension": patch
"@oppenheimer/shared": minor
"@oppenheimer/backend-core": patch
"@oppenheimer/frontend-core": patch
"@oppenheimer/frontend-consumer": patch
"@oppenheimer/frontend-mobile": patch
---

`Time`, `Duration` and `Clock` are also exported from
`@oppenheimer/shared/time`, with no dependency, so the clients use them too;
`@oppenheimer/backend-core` re-exports the same classes. Elapsed windows,
deadlines, lifetimes and cutoffs are computed with them. A host's signed
assertion whose `exp` or `iat` is past the range of a date is now refused
(`HOSTS_005`) instead of passing the freshness check.
