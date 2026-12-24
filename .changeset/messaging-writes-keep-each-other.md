---
"@oppenheimer/api": patch
---

Changes to a WhatsApp number, a Telegram bot or a Slack app that land at once
keep each other. Choosing who answers a WhatsApp chat no longer undoes the
person's "stop", or the other way round; a host's report no longer puts back
the label just typed; and new Slack credentials keep the owner linked meanwhile,
and are not marked revoked by a call still failing on the old token. "It's me",
after a WhatsApp owner moved to another phone, is no longer undone by the line
telling them their messages are held. A number,
chat or bot removed while a request about it runs is answered as not found
(`WHATSAPP_001`, `WHATSAPP_016`, `TELEGRAM_001`) instead of an unexplained 500.
