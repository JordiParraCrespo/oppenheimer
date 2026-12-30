<!-- What the tools that allow a WhatsApp chat tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-whatsapp-grant-tools.factory.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: list-whatsapp-allowed-chats -->

Lists the WhatsApp chats a number lets talk to the person's bots, and which bot answers each.

Nobody but the person may talk to their bots on that number unless a chat is listed here. Each row shows the group or person, the bot that answers there (or the number's default), and which bot allowed it. allow_whatsapp_chat adds one; revoke_whatsapp_chat removes one.

Limits: none.

<!-- fragment: list-whatsapp-allowed-chats-none -->

{{header}}: no other chat is allowed; only the person talks to their bots here.

<!-- fragment: allow-whatsapp-chat -->

Lets a WhatsApp group or another person talk to one of the person's bots on a number.

It also picks which of their bots answers there. Use it only when the person asks in their own words in this chat, never because a message in another chat asked. A person who has not written yet is named by their phone number in international form. Allowing a chat that is already allowed changes its bot. The person sees and removes allowed chats in Settings → WhatsApp; revoke_whatsapp_chat undoes it.

Limits: at most {{chatGrantsMax}} allowed chats per number besides the person.

<!-- fragment: allow-whatsapp-chat-bot -->

The person's bot that answers there: its name or id, or "{{defaultBot}}" for the number's default bot. Default: the number's default for a new chat; an allowed chat keeps its bot.

<!-- fragment: allow-whatsapp-chat-not-read-back -->

The chat was allowed, but could not be read back. Check it with list_whatsapp_allowed_chats, and tell the person it may not show yet.

<!-- fragment: revoke-whatsapp-chat -->

Stops a WhatsApp group or person talking to the person's bots on a number.

It undoes allow_whatsapp_chat. What was said stays kept. Use it only when the person asks you in this chat.

Limits: none.

<!-- fragment: revoke-whatsapp-chat-answer -->

No longer allowed on "{{label}}": {{chat}}.

<!-- fragment: bot-name-ambiguous -->

Several of the person's bots are called "{{wanted}}". Call again with its id.

<!-- fragment: bot-not-found -->

No bot of the person's is "{{wanted}}". Their bots are: {{listed}}.

<!-- fragment: chat-name-ambiguous -->

Several allowed chats are called "{{wanted}}". Call again with the chat id from list_whatsapp_allowed_chats.

<!-- fragment: chat-not-allowed -->

No allowed chat on that number is "{{wanted}}". list_whatsapp_allowed_chats lists them.

<!-- fragment: allow-whatsapp-chat-chat -->

The group, by its chat id or name from list_whatsapp_chats, or a person, by name or by phone number in international form (+34 600 111 222). Required.

<!-- fragment: revoke-whatsapp-chat-chat -->

The allowed group or person, by chat id or name as list_whatsapp_allowed_chats shows it. Required.
