---
"@oppenheimer/api": patch
---

Creating and archiving a project raise named `AppError` subclasses (`ProjectNotFoundError`, `ProjectHasOpenSessionsError`, …), each built from its `ProjectErrors` entry by the shared `namedErrorClass`, which the admin errors now use too. Only those two slices raise the classes; every other path still raises the same codes as a plain `AppError`, so the code stays what callers match on. Codes, statuses, problem documents, details and the admin class names are unchanged.
