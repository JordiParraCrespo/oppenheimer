---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
"@oppenheimer/translations": patch
---

Only a superadmin can edit the `superadmin` role, or add a rule that denies to a
global role; an `admin` is refused with `ROLE_009`. A deny beats every allow and
superadmins hold the `user` and `owner` roles like everybody else, so an `admin`
could take the whole API from every superadmin with one request. A deny a role
already has can still be sent back when an `admin` edits the rest of it.
