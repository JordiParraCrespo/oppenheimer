---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/web": minor
"@oppenheimer/api-client": patch
---

The Inbox is permanent: the `inbox` release flag, on by default and due to
expire on 2026-12-31, is gone. The rail and the phone's tab bar always show
the item, `/inbox` always opens it, and the `/v1/inbox` routes no longer
answer `FLAG_003`. Targeting stored for the key is ignored.
