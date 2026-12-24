---
"@oppenheimer/api": patch
---

Linking two WhatsApp numbers, or two Telegram bots, on one host at the same
moment no longer answers the second with an unexplained 500. It is answered as
a link that came right after the first: the person's own number pairs again,
and another person's is refused as taken (`WHATSAPP_006`, `TELEGRAM_006`).
