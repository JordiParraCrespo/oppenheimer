---
'@oppenheimer/api': patch
'@oppenheimer/shared': patch
'@oppenheimer/backend-ddd': patch
---

Messages a bot sends at the same moment on WhatsApp or Telegram can no longer
pass the day's limit together, two changes to the automation limits saved at
once are both kept, a name made only of spaces is refused, and an administrator
can create an account again (`POST /v1/admin/users` answered 502).
