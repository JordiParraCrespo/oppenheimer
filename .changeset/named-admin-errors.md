---
"@oppenheimer/api": patch
---

Admin failures are raised as named `AppError` subclasses (`AdminNotAllowedError`, `AdminUpstreamFailedError`, …), one per `AdminErrors` entry, including every Better Auth failure `invokeAdminApi` folds onto the catalog. Codes, statuses, problem documents, `upstreamCode` and causes are unchanged.
