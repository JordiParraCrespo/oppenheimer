---
"@oppenheimer/api": patch
---

Nobody can choose an account's id on `/api/auth/admin/create-user` or
`/api/auth/admin/update-user`: a call that sends `data.id` is refused with 400
`ACCOUNT_ID_NOT_SETTABLE`. An `admin` could make an account under the id of a
deleted break-glass superadmin that `BETTER_AUTH_ADMIN_USER_IDS` still named, and
so become a superadmin.
