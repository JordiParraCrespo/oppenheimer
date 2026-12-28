---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
"@oppenheimer/translations": patch
---

`DELETE /v1/admin/users/{id}` deletes an account the way `DELETE /v1/users/{id}`
does: its automations, hosts, sessions, projects and workspace first, the account
and its sign-ins last, in one write. It used to answer 502 for a person who had
started a session or connected GitHub, and leave their account with nobody able
to sign in to it. No account delete takes a workspace that somebody else owns too.
An account that such a workspace still names (a session they started or that
ran on their host, a GitHub installation they connected) is refused with `USER_004` before anything goes, where
the delete used to stop after the rest was erased. `POST /api/auth/admin/remove-user`
answers 404: it had the same fault.
