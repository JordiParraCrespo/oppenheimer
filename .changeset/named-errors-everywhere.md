---
"@oppenheimer/api": patch
"@oppenheimer/backend-authz": patch
"@oppenheimer/backend-core": minor
---

Every API module raises its own catalog entries as named `AppError` subclasses (`SessionNotFoundError`, `GithubUpstreamFailedError`, …) built by the shared `namedErrorClass`, the Better Auth façades included, and so does the authz kernel's `TENANT_001`. `requireFound` takes a named class as well as a catalog entry. No code, status, title, detail, extension or problem document changes; logs and error reports name the class instead of `AppError`. Another module's code, an entry picked at run time and a provider's rate limit are still a plain `AppError`, so `error.code` stays what callers match on.
