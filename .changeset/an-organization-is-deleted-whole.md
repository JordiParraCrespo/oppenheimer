---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
"@oppenheimer/translations": patch
---

`DELETE /v1/organizations/{id}` deletes an organization whole or not at all. One
that still held sessions was refused with 502 `ORG_016` after its members and
invitations were already gone, so its owner could not open it again. It now answers
409 `ORG_017`, and the organization, its members, its invitations and the caller's
selected organization stay as they were.
