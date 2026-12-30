---
"@oppenheimer/shared": minor
"@oppenheimer/backend-core": minor
"@oppenheimer/backend-ddd": minor
"@oppenheimer/api": patch
"@oppenheimer/frontend-consumer": patch
---

One copy of each small helper that the API had written several times.

- `@oppenheimer/shared/json`: `recordOf`, `listOf`, `textOf` and `parsedRecordOf`, how JSON from outside is read.
- `@oppenheimer/shared`: `knownScopes`, `oneLine` and `fillSlots`; `calendarDayIn` in `/time` and `freshInputTokens` in `/pricing`.
- `@oppenheimer/backend-core`: `secretBucket` and `ifMatchVersion`.
- `@oppenheimer/backend-ddd`: a list's cursor whose key holds a NUL is refused for every list, not for two of them.
