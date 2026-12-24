---
"@oppenheimer/web": patch
"@oppenheimer/tsconfig": minor
---

Every module of the console sits directly under `src/`, each screen, table,
dialog and sidebar with its own parts, hooks and helpers beside it. The import
rules take an app without a `features/` directory, and the console refuses a
new one.
