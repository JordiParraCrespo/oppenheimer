---
"@oppenheimer/agents-sdk": patch
"@oppenheimer/backend-agents": patch
---

A bot's turn that OpenAI refuses, for its content or a picture in it, after it started answering now says so: the chat asks for another message or model instead of offering to send the same one again, and the bots' own loop no longer sends it again by itself. On a ChatGPT or OpenAI bot, a rate limit, a spent quota and a full context that arrive the same way are named too, and so is a refused key. When OpenAI asks a bot to slow down, the chat says it is a rate limit, not that the provider is down.
