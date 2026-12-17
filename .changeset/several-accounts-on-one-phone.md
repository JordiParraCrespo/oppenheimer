---
"@oppenheimer/mobile": minor
"@oppenheimer/frontend-mobile": minor
"@oppenheimer/frontend-core": minor
"@oppenheimer/translations": minor
---

Several accounts can be signed in on the phone, as in Gmail's app. Each keeps
its own session cookie in the secure store and one is active for the whole
app; Account lists them to switch between, adds another, and signs one or all
of them out. A switch drops every read and unmounts the previous account's
screens, streams and sockets before the next account's draw
(`useAccountChange` in the kernel).
