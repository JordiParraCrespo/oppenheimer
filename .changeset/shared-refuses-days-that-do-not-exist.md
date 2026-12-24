---
"@oppenheimer/shared": patch
"@oppenheimer/api": patch
"@oppenheimer/web": patch
---

A one-time schedule on a day that does not exist (31 February, month 13) is
refused, naming the date, instead of running on another day. A profile's first
and last name can no longer be only spaces, and the spaces around them and
around a host's name are dropped. A new bot whose name holds `$$`, `$&` or `$'`
is told its name as it was typed. What was stored before still loads.
