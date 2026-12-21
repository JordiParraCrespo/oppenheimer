---
"@oppenheimer/api": patch
---

Dictation and voice notes share one bounded transport. A transcription now reads its answer inside its limiter slot, stops at 1 MiB and cancels the rest instead of buffering whatever a server streams, and a body that stalls past the 60 s deadline answers `VOICE_006` instead of an unhandled 500. Each direction keeps its own deadline, cap, answer format, codes and refusal wording.
