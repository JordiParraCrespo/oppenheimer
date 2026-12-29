---
"@oppenheimer/api": patch
"@oppenheimer/api-client": patch
"@oppenheimer/translations": patch
---

What a superadmin may do comes from the `superadmin` role alone, and only a
superadmin can edit that role; an `admin` is refused with `ROLE_009`. A rule that
denies beats every allow, and superadmins hold `user` and `owner` like everybody
else, so an `admin` could take the whole API from every superadmin with one
request to any of the three.
