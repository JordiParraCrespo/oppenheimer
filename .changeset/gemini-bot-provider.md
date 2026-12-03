---
"@oppenheimer/shared": minor
"@oppenheimer/backend-agents": minor
"@oppenheimer/api": minor
"@oppenheimer/api-client": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": patch
---

Gemini as a bot model provider, on a Gemini API key (`product/design/bots/bots.md` §2).

- `@oppenheimer/shared`: `gemini` in `BOT_PROVIDERS`, after Grok and before
  GLM in `BOT_PROVIDER_PREFERENCE`, with Gemini 4 Neon (the default), Gemini
  4 Carbon, Gemini 4 Hydrogen and Gemini 3.8 Flash; Neon and Hydrogen take
  effort up to `xhigh` (`GEMINI_API_XHIGH_LEVELS`).
- `@oppenheimer/backend-agents`: `GeminiBotEngine`, the OpenAI engine in Chat
  Completions mode pointed at the Gemini API's OpenAI-compatible endpoint;
  `ResponsesEndpoint.chatCompletions` for an endpoint with no Responses API.
- `@oppenheimer/api`: `gemini` in every provider check (credentials, bots,
  turns, model calls, the utility and voice-polish choices); its key is
  stored like OpenAI's.
- `@oppenheimer/web`: Gemini's row in Settings → Model providers, drawn with
  Antigravity's mark in the model button.
