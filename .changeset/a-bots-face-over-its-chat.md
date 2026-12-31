---
"@oppenheimer/web": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": patch
---

A bot's chat has no bar: its face stands centred over the messages and opens its panel, which holds its menu too and whose top stays while the list scrolls. In a window too narrow for both, a bot now opens on its chat, and its panel covers it once you ask for it. Your own messages are pastel blue, in bots' chats and sessions'.

- `@oppenheimer/design-system-web`: `ChatFloatingHead`, `ChatFace`, `ChatFaceSkeleton` and `ActivityPanelBody`; `useMediaQuery`; `IconButton` takes `floating` and `ActivityPanelHead` a `leading` slot; `ChatUserMessage` loses `tone` for one blue (`--chat-own`).
- `@oppenheimer/frontend-web`: `SidebarToggle` takes `variant` and `size`; a jump to a message lands under what floats over the chat.
