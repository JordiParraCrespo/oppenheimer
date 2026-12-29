---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
"@oppenheimer/translations": patch
---

Only a superadmin can change a superadmin's account. An `admin` who deletes, bans
or renames one, sets its password, email or assigned roles, or ends its sessions
is refused: `ADMIN_010` on `/v1/admin`, `USER_005` on `/v1/users/{id}`, and 403 on
`/api/auth/admin`, whose list of a superadmin's sessions, tokens included, is
refused too. An `admin` could set a superadmin's password and sign in
as them. What an `admin` may do to every other account is unchanged.
