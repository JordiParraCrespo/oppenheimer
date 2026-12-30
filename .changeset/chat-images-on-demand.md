---
"@oppenheimer/shared": minor
"@oppenheimer/runner": minor
"@oppenheimer/api": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/frontend-web": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/web": minor
---

The screenshots an agent read are in the step that read them, and a Claude
Code session's host sends one only when the step is opened. Its chat used to
carry a preview of every image, which made scrolling up through a session full
of screenshots slow. An entry now names each image by where it is in the
transcript, the console asks for it (`chat.image` on the attach socket,
`attachment.chat.image` on the link, capability `attachment.chat.image`), a
tile holds its place until it comes, and one that never does is asked again
from its tile. An image pasted with a prompt stays on the message and is asked
for as it scrolls into view. A runner without the capability still sends its
previews in the entries.
