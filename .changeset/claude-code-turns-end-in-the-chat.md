---
"@oppenheimer/runner": patch
"@oppenheimer/shared": patch
"@oppenheimer/translations": patch
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/web": minor
---

A Claude Code turn stopped before its first word, or cut off by a restart, now ends in the chat, where it stayed at work and held every message after it. The message it was stopped on is no longer joined to the next one. The chat shows Claude Code's own words from the moment it starts, and why it is trying a request again. A message sent while an agent opens on a question waits for the answer.
