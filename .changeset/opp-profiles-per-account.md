---
"@oppenheimer/cli": minor
---

`opp` holds one profile per account: `opp login` writes `default`, `opp --profile <name> login` stores another account's token beside it in `~/.config/oppenheimer/profiles/<name>.json` (0600), `opp --profile <name> …` or `OPP_PROFILE` acts as it, and `opp profiles` lists them. A named profile uses only its own token (never `OPPENHEIMER_API_TOKEN`'s), and a command with no profile named acts as `default` rather than the last one logged in. The single `config.json` older versions wrote moves into the profile files on the first run, kept aside as `config.json.migrated`; `OPPENHEIMER_CONFIG_DIR` names the folder, and an old file named by `OPPENHEIMER_CONFIG` gets a folder of its own beside it (`work.json` → `work.json.d/`, even when `OPPENHEIMER_CONFIG_DIR` is set), so two old files never share profiles.
