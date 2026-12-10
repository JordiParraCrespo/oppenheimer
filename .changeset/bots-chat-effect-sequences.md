---
'@oppenheimer/api': minor
'@oppenheimer/web': minor
'@oppenheimer/shared': minor
---

Asked for several effects or all of them, a bot plays them with one `play_effects` call, one after another in a single turn, each at most once. The console plays every effect one at a time through a bounded queue that stops when the chat closes and starts nothing under reduced motion. The unasked `play_effect` keeps its two-a-turn cap.
