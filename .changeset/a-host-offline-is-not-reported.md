---
"@oppenheimer/api": patch
"@oppenheimer/backend-core": patch
"@oppenheimer/backend-ddd": patch
---

The API no longer sends Sentry an error when a person's own host is offline or does not answer in time. It is still logged, with its correlation id.
