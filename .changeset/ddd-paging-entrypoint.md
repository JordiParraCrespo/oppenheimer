---
"@oppenheimer/backend-ddd": minor
"@oppenheimer/backend-core": patch
"@oppenheimer/backend-error-reporting": patch
"@oppenheimer/api": patch
---

`@oppenheimer/backend-ddd/paging` is the cursor contract on its own:
`CursorCodec`, `keysetCursorOf`, `listCursorOf`, `isPrintedTimestamptz` and
their types, with no TypeORM behind them. The API's nine cursor policies import
it, so no domain file loads TypeORM through the package's root, and
`backend-core` and `backend-error-reporting` take what they need from
`/domain`, so requiring either no longer loads TypeORM. The root and
`/persistence` export what they did, as the same bindings, and every cursor is
encoded, decoded and refused as before.
