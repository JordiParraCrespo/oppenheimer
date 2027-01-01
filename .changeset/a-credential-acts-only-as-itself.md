---
'@oppenheimer/api': patch
---

A credential acts only as itself. An `x-api-key` or a bearer that nobody issued is refused, also when a valid session is on the same request, and one session token counts against one rate limit however it is written. A token pinned to some organizations no longer reaches the workspaces and invitations of another by their id: they answer "not found", and `GET /v1/invitations` leaves them out.
