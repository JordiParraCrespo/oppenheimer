---
'@oppenheimer/backend-ddd': minor
'@oppenheimer/api': patch
---

`keysetCursorOf` takes a `key` check, and the package exports `isPrintedTimestamptz` and `isUuidText`, so every keyset list validates its cursor the same way. A bot's approvals and follow-ups build their cursor on it, with `*` as the scope for every status, instead of a copy of its own; a forged key such as the 31st of February is now refused as a 400 there too.
