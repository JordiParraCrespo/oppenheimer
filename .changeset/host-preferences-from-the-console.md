---
"@oppenheimer/shared": minor
"@oppenheimer/runner": minor
"@oppenheimer/api": minor
"@oppenheimer/frontend-consumer": minor
"@oppenheimer/api-client": minor
"@oppenheimer/web": minor
"@oppenheimer/translations": minor
---

A host's preferences are chosen from the console: Settings → Hosts, a host's
Settings…, sets idle stop, agent updates, WhatsApp, Telegram, the device
screen width and the release channel on the host's runner. A variable in the
runner's environment still wins, and the console shows it as set on the host.

- `@oppenheimer/shared`: `host.settings.set` takes the preference fields and `host.settings` answers `preferences`, gated on the `host.preferences` capability; `hostPreferencesChangeSchema` and `HostPreferencesDto`.
- `@oppenheimer/runner`: names `host.preferences`; saves the choices in `config.json` under `preferences`, reads each setting from the environment first, then that, and restarts the service to apply a change.
- `@oppenheimer/api`: `GET` and `PUT /v1/hosts/{id}/preferences`, with `SESSIONS_061`–`SESSIONS_064`.
- `@oppenheimer/frontend-consumer`: `useSuspenseHostPreferences`, `useUpdateHostPreferences`.
