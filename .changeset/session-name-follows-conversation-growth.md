---
'@oppenheimer/api': minor
---

A session's name keeps following its conversation. A derived name is written again each time the conversation doubles in length (or the agent opens a new one), from the person's first and latest prompts and the current name, which the model keeps when it still fits. Claude Code cloud sessions are renamed too, from the chat copy the API holds, and a session adopted from claude.ai counts its title as a model's (`nameSource: model`), so it is no longer stuck with its first title. A name a person typed is still never replaced.
