---
"@oppenheimer/web": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/design-system-web": patch
"@oppenheimer/translations": patch
---

A bot's chat has your messages as marks in its left margin, as a session's
chat does: point at one to preview it with its answer, press it to go there.
The kit's `ChatMessagesNavigator` and `ChatMessagePreview` draw it for both.
In a chat with more marks than fit, a wheel over them now scrolls the chat,
and the strip follows.
