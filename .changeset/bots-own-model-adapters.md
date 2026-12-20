---
'@oppenheimer/backend-engine': minor
---

A new package for the bots' own agent loop. Its first layer talks to
models: a `ModelProvider` port with neutral types, adapters for Anthropic
Messages (Anthropic, GLM, DeepSeek), OpenAI Responses (OpenAI, ChatGPT,
xAI) and OpenAI Chat Completions (Gemini) over a `Transport` port, one
error list of six kinds, and a registry. Not used by any bot yet.
