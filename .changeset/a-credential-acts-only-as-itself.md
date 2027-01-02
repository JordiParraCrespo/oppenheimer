---
'@oppenheimer/api': patch
---

A credential acts only as itself. An `x-api-key` or a bearer that nobody issued is refused on every `/v1` route, also when a valid session is on the same request, and a session token presented as a bearer counts against the same rate limit as its cookie, however the bearer writes it. A token pinned to some organizations no longer reaches the workspaces and invitations of another by their id: they answer "not found", and the lists of your invitations leave them out. It opens no session shared from another organization either. A platform admin's token pinned to several organizations no longer reads the rows of the others where a request names none. A token pinned to one organization now acts in it also where its owner had another one open. A credential with no organization of its own names one when it lists or creates workspaces (`TENANT_001` otherwise), as on the other workspace routes.
