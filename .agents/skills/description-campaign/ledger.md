# Description campaign ledger

Where the campaign stands. "Removed" is the number of strings taken off the
console (each in every locale).

## Passes

| Pass | Kind | Removed | Guard |
| --- | --- | --- | --- |
| 1 (2026-12-07) | Page intros: the paragraph under a page's title | 19 | `SettingsTitle` lost `description`; "No page intro" in `interface-design.md` |

Pass 1 removed the Artifacts page's intro (a `<p>` under its `PageHeader`)
and the 18 settings pages' (`SettingsTitle`'s `description`): Memory, Model
providers, Cloud agents, Mail, Telegram, WhatsApp and a WhatsApp number's
chats, Agents, Hosts, Repositories, and a bot's Profile, Instructions,
Memory, Skills, Routines, Permissions, Gateways and Home host. Found by
grepping `<SettingsTitle` for `description=` and every `PageHeader` for a
`<p>` after its row. Nothing was kept.

## Next

Each is the user's call before it starts (step 1 of a pass). Counts are
from `apps/web/src` on 2026-12-07.

- **Empty-state bodies** (62 `EmptyState.Description`): cut the ones that
  restate their title ("No artifacts yet" / "Ask a bot for a report or a
  page to keep, and it shows up here."), keep the ones that name the one
  next step.
- **Settings row hints** (`SettingsRow`'s `hint`, 13 uses, and about 50
  `…Hint` keys): cut a hint that repeats its label ("Learn automatically" /
  "Save facts it picks up in chat without asking" stays only if the label
  alone is unclear).
- **Section subtitles**: lines under a section's heading inside a page
  (a bot's Slack panel, Model providers' voice and utility sections).
- **Dialog descriptions** (22 `DialogDescription`, 24 confirm
  `description`s): keep what a destructive confirm loses, cut the rest.
- **Auth and onboarding subtitles** (9 `AuthSubtitle`, the onboarding
  steps' descriptions).
- **The phone app** (`apps/mobile`): the same kinds, once its screens grow
  past the shell.

## Open calls

None.
