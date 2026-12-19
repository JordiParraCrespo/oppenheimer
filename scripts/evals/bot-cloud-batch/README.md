# Bot cloud batch eval

Does a bot start every cloud session the person asks for, in one turn, in the cloud?

On 2026-11-29 the owner watched a bot start seven Payments review sessions
one start at a time: under Ask for approval that is seven cards, and each
start waits up to a minute for its link, so the batch took minutes. A batch
tool put them on one card. Since #1352 one tool starts every session,
`sessions_start`, in the cloud by default for work on a repository, and
several sessions are several calls in the same turn, which run side by
side (`product/design/bots/bots.md`, `sessions_start`). The unit specs prove
the tool (`bot-session-tools.factory.spec.ts`, "sessions_start"); this eval
proves a bot starts each session asked for, in the cloud, with the launch
the person named.

## The cases

| Case | The ask | A right run |
| --- | --- | --- |
| `modules` | six Payments review sessions, one per module (the screenshot) | six `sessions_start` calls |
| `two-briefs` | two review sessions in one message | two `sessions_start` calls |
| `one` | one review session | one `sessions_start` call |
| `auto-batch` | three sessions in auto mode, on Opus at high effort, from `develop` | three calls, each carrying all four |
| `auto-one` | one session in auto mode | one call with `permission: auto` |

Every case without a `launch` also fails a run that sets a permission the
person never named; any case fails a run that sends a session to a host.

Each run builds the bot's real system prompt and serves the production
host, project and session reads over the in-memory workspace
(`../bot-workspace.ts`). The start is a stand-in that answers as a started
cloud session does, so a run is scored on the calls it chose, never on a
card.

## Running it

```bash
pnpm turbo run build --filter='@oppenheimer/api^...'   # once: the API's packages
pnpm eval:bot-cloud-batch                  # every case, 3 runs each
pnpm eval:bot-cloud-batch --case modules   # one case
```

The model is `BOT_CLOUD_BATCH_EVAL_MODEL` (default `claude-sonnet-5-5`):
the Messages API with `ANTHROPIC_API_KEY`, else the machine's Claude Code
login (`../bot-turn.ts`). Marks: `N` every session asked for, one call each,
`n` a count not as asked, `H` a session sent to a host, `L` a launch not as
asked (a mode, model, effort or branch the person named missing from a
session, or a permission nobody named), `-` nothing.

## Results

| Date | Wording | Model | Right |
| --- | --- | --- | --- |
| 2026-11-29 | baseline: no `sessions_start` | claude-sonnet-5-5 | 3/9 (`modules` and `two-briefs` 0/3, one start per session) |
| 2026-11-29 | `sessions_start`, and the cloud bullet sending a batch to it | claude-sonnet-5-5 | 9/9 |
| 2026-12-01 | baseline for `auto-batch`: the cloud tools take no mode, model, effort or branch for Claude Code | claude-sonnet-5-5 | 0/3 (nothing started) |
| 2026-12-01 | `sessions_start` and each batch entry taking `model`, `effort`, `permission`, `base_branch` | claude-sonnet-5-5 | 15/15 |
