---
"@oppenheimer/api": patch
---

Every project command, lookup and query, the dictation and speech commands, the voice providers that need a model and a voice, and the calendar's commands and connect state raise named `AppError` subclasses (`ProjectInvalidRepositoriesError`, `VoiceSynthesisUnavailableError`, `CalendarGoogleGrantRefusedError`, …), each built from its catalog entry by the shared `namedErrorClass`. No code, status, title, detail or problem document changes, and other modules still match these failures by code.
