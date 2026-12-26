---
"@oppenheimer/backend-core": patch
---

`AllExceptionsFilter` keeps only what a failure does to the request (the log line, the report, `Retry-After`, the response or the cut stream); which problem document an exception becomes is decided in one internal module. Responses, logs and exports are unchanged.
