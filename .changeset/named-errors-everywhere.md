---
"@oppenheimer/api": patch
"@oppenheimer/backend-authz": patch
"@oppenheimer/backend-core": minor
---

Every entry of every error catalog now has a named `AppError` subclass (`SessionNotFoundError`, `GithubRateLimitedError`, …), built by the new shared `namedCatalogErrors`, and each module raises its own codes as those classes, including the ones it picks at run time: a session's refusal, a mapped GitHub status, a provider's rate limit, an upload's refusal. `requireFound`, `UpstreamLimiter` and `upstreamRateLimited` take a named class as well as a catalog entry. No code, status, title, detail, extension or problem document changes; logs and error reports name the class instead of `AppError`. Another module's code is still a plain `AppError`, so `error.code` stays what callers match on.
