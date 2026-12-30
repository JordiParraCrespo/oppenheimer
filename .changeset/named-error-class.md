---
"@oppenheimer/backend-core": minor
---

`namedErrorClass(prefix, key, definition)` builds an `AppError` subclass of one catalog entry, named after its key (`'Project'`, `'NOT_FOUND'` → `ProjectNotFoundError`), so a module can name its catalog entries as classes without copying the machinery. It refuses a key that is not SCREAMING_SNAKE_CASE.
