---
"@oppenheimer/shared": minor
"@oppenheimer/api": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/api-client": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
---

Session titles and pull request briefs run on the workspace's choice.
Settings → Model providers has a Titles & briefs tab: Automatic (the
server's `LLM_*`, as before), one of the workspace's own bot providers and
a model (its own credential, through a bot engine), or Off, which sends
nothing.

- `@oppenheimer/shared`: `utilityModelSettingsSchema`, `UTILITY_MODEL_CHOICES`, `UtilityModelSettingsDto`.
- `@oppenheimer/api`: `utility_model_settings`, `GET` and `PUT /v1/utility-model`, and `UTILITY_LLM`, which the session namer and the brief now ask.
- `@oppenheimer/frontend-consumer`: `useSuspenseUtilityModel`, `useUpdateUtilityModel`.
