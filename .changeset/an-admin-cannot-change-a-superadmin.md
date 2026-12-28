---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
"@oppenheimer/translations": patch
---

Only a superadmin can change a superadmin's account. An `admin` who deletes, bans
or renames one, sets its password or email, or ends or reads its sessions is
refused with `ADMIN_010` (`USER_005` on `/v1/users/{id}`), on `/v1/admin` and on
`/api/auth/admin` alike. An `admin` could set a superadmin's password and sign in
as them. What an `admin` may do to every other account is unchanged.
