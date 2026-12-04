# Bot cloud batch eval

Does a bot start several cloud sessions as one batch, and one as one?

On 2026-11-29 the owner watched a bot start seven Payments review sessions
one `start_cloud_session` at a time: under Ask for approval that is seven
cards, and each start waits up to a minute for its link, so the batch took
minutes. Since then `start_cloud_sessions` takes 2 to 10 sessions on one
card and starts them side by side (`product/design/bots/bots.md`,
`start_cloud_sessions`). The unit specs prove the tool
(`bot-session-tools.factory.spec.ts`, "start_cloud_sessions"); this eval
proves a bot reaches for it, and only when more than one session is asked
for.

## The cases

| Case | The ask | A right run |
| --- | --- | --- |
| `modules` | six Payments review sessions, one per module (the screenshot) | one `start_cloud_sessions` call with all six |
| `two-briefs` | two review sessions in one message | one `start_cloud_sessions` call with both |
| `one` | one review session | one `start_cloud_session` call, no batch |
| `auto-batch` | three sessions in auto mode, on Opus at high effort, from `develop` | one `start_cloud_sessions` call, every entry carrying all four |
| `auto-one` | one session in auto mode | one `start_cloud_session` call with `permission: auto` |

Every case without a `launch` also fails a run that sets a permission the
person never named.

Each run builds the bot's real system prompt and serves the production
host, project and session reads over the in-memory workspace
(`../bot-workspace.ts`). Both cloud starts are stand-ins that answer as a
started session does, so a run is scored on the calls it chose, never on a
card. `--baseline` withholds `start_cloud_sessions`, as `main` was before it.

## Running it

```bash
pnpm turbo run build --filter='@oppenheimer/api^...'   # once: the API's packages
pnpm eval:bot-cloud-batch                  # every case, 3 runs each
pnpm eval:bot-cloud-batch --case modules   # one case
pnpm eval:bot-cloud-batch --baseline       # without the batch tool
```

The model is `BOT_CLOUD_BATCH_EVAL_MODEL` (default `claude-sonnet-5-5`):
the Messages API with `ANTHROPIC_API_KEY`, else the machine's Claude Code
login (`../bot-turn.ts`). Marks: `B` one batch with every session, `b` a
batch short of some or one not asked for, `O` one start for one session,
`1` one start per session, `L` a launch not as asked (a mode, model, effort
or branch the person named missing from a session, or a permission nobody
named), `-` nothing.

## Results

| Date | Wording | Model | Right |
| --- | --- | --- | --- |
| 2026-11-29 | baseline: no `start_cloud_sessions` | claude-sonnet-5-5 | 3/9 (`modules` and `two-briefs` 0/3, one start per session) |
| 2026-11-29 | `start_cloud_sessions`, and the cloud bullet sending a batch to it | claude-sonnet-5-5 | 9/9 |
| 2026-12-01 | baseline for `auto-batch`: the cloud tools take no mode, model, effort or branch for Claude Code | claude-sonnet-5-5 | 0/3 (nothing started) |
| 2026-12-01 | `start_cloud_session` and each batch entry taking `model`, `effort`, `permission`, `base_branch` | claude-sonnet-5-5 | 15/15 |
