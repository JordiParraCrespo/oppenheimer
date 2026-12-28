---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
---

`DELETE /v1/admin/users/{id}` deletes an account the way `DELETE /v1/users/{id}`
does: its automations, hosts, sessions, projects and workspace first, the account
and its sign-ins last, in one write. It used to answer 502 for a person who had
started a session or connected GitHub, and leave their account with nobody able
to sign in to it. No account delete takes a workspace that somebody else owns too.
