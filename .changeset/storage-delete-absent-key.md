---
"@oppenheimer/backend-storage": patch
---

`delete` of a key with nothing under it resolves on the local back-end as it already does on S3; every other I/O error still rejects.
