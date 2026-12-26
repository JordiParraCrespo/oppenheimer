---
"@oppenheimer/api": minor
"@oppenheimer/shared": minor
"@oppenheimer/api-client": patch
---

A role's deny whose conditions cannot be evaluated is no longer ignored. The
permission engine silently skipped conditions it does not support, so a deny
written with `$or` denied nothing.
Creating or editing a role now refuses such conditions with `VALIDATION_FAILED`,
naming where each is. A rule already stored with them fails closed: an allow
grants nothing, and a deny applies to every record of its subject.

Two replacements of a person's roles at once no longer leave both sets, or fail
on a role they share, and a role is created in one transaction with the version
that invalidates cached permissions.
