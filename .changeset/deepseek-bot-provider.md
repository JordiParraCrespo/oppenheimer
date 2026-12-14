---
"@oppenheimer/shared": minor
"@oppenheimer/backend-agents": minor
"@oppenheimer/api": minor
"@oppenheimer/api-client": minor
"@oppenheimer/web": minor
"@oppenheimer/design-system-web": minor
"@oppenheimer/translations": patch
---

DeepSeek V4.1 Flash 1214, released 2026-12-14, for the bots and OpenCode's
picker (`product/design/bots/bots.md` §2).

- `@oppenheimer/shared`: `deepseek` in `BOT_PROVIDERS`, last in
  `BOT_PROVIDER_PREFERENCE`, with `deepseek-flash` (DeepSeek V4.1 Flash 1214,
  the default) and `deepseek-v4-pro`, low/high/max effort, 1,048,576-token
  windows, no images. OpenCode's `deepseek/deepseek-flash`, the alias that now
  serves 1214, is labelled DeepSeek V4.1 Flash 1214 and listed first.
- `@oppenheimer/backend-agents`: provider `deepseek` on the Claude engine,
  through DeepSeek's Anthropic-compatible endpoint
  (`https://api.deepseek.com/anthropic`), told the catalog's window, without
  web search (`claudeBuiltInTools`).
- `@oppenheimer/api`: `deepseek` in every provider check (credentials, bots,
  turns, model calls, usage, the utility and voice-polish choices); its key is
  stored like GLM's.
- `@oppenheimer/web` and `@oppenheimer/design-system-web`: DeepSeek's row in
  Settings → Model providers, drawn with DeepSeek's whale (`AgentMark`
  `deepseek`, from Lobe Icons).
