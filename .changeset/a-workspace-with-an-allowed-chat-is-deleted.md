---
"@oppenheimer/api": patch
---

A workspace that allows a WhatsApp chat for one named bot can be deleted, and so can
its owner's account. Both answered 502 (`ORG_016`, `ADMIN_008`), because the chat's
permission still held the bot. Deleting only that bot is still refused (`BOTS_043`).
