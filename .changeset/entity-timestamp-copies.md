---
"@oppenheimer/backend-ddd": patch
---

Entity holds `createdAt` and `updatedAt` as private copies: the Dates it is built or touched with, and the ones its accessors, `getProps()` and `toObject()` return, no longer share an instance with the caller, so mutating one cannot rewrite the entity's timestamps.
