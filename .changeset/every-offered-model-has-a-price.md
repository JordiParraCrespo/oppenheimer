---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/backend-agents": patch
"@oppenheimer/backend-engine": patch
---

Analytics prices every model the bots, Codex and Antigravity offer, not only
Claude's: OpenAI, Gemini (Gemini 4 Neon among them), Grok, GLM, DeepSeek, Kimi
and Muse, each read off its provider's pricing page with the date. A model
with no published price still reads "No price".

A bot on OpenAI or a ChatGPT sign-in now records the tokens written to the
prompt cache apart from its input, since GPT-5.6 and later charge more for them.
