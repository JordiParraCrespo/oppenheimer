---
'@oppenheimer/go-execx': minor
---

`Spec.Grace` asks a command's process group to end (SIGTERM) and kills what is
left once it is over, so a command that is cancelled can clean up after itself.
