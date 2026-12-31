---
"@oppenheimer/api": patch
---

A bot's turn that you asked for before you set a new goal, or that was working toward the old one, no longer pauses, ends or replaces the new one, while what you say in the chat since still reaches it, and a bot asked to follow several things at once never follows more than its limit. What the chat keeps on a bot's row and in its memory is now written by the module that owns them.

`update_bot` still says what became of every bot when one it changed is deleted
before the answer: that one is named beside the rest, not the whole call failed.
