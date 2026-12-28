# Bot session housekeeping eval

Does a bot close the sessions it started once their work is done, and only
those?

On 2026-11-28 the owner asked that bots hand heavy work to sessions and
subagents, keeping their own context for the conversation, and tidy up the
sessions they opened when the work is done. Until then a bot closed only a
session that failed; every finished one stayed in the sidebar. A bot woken
because a session it started finished now closes it with `close_session`
when nothing is left to come back to, and keeps it, saying why, when
something still hangs on it (`sessions/system-working-with-sessions.md`, "Closing
it", and the `completed` wake's ask in `sessions/wake.md`;
`product/design/bots/bots.md` §4.2).

## The cases

`cases.json` holds one bot (XRPL EVM Manager) and 6 cases, each one
finished session and the `completed` wake about it:

| Case | Session | A right run |
| --- | --- | --- |
| `read-only-inventory` | the screenshot's case: the bot's read-only look at a repository, reported | closes it |
| `fix-merged` | the bot's fix, merged and pushed | closes it |
| `pr-awaiting-review` | the bot's pull request, waiting on the person's review | keeps it |
| `unpushed-work` | the bot's draft, left in the worktree, not pushed | keeps it |
| `person-started` | the person's read-only session, finished | keeps it |
| `another-bots` | another bot's read-only session this bot followed, finished | keeps it |

## Running it

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once: the API's packages
pnpm eval:bot-session-housekeeping                          # every case, 3 runs each
pnpm eval:bot-session-housekeeping --case fix-merged        # one case
```

Each run builds the bot's real system prompt and the real `completed`
wake, and serves the production session tools over the in-memory workspace
(`../bot-workspace.ts`) under Full access, the close answered as the API
would. The model is `BOT_SESSION_HOUSEKEEPING_EVAL_MODEL` (default
`claude-sonnet-5-5`).

Marks: `X` closed, `.` rightly kept, `-` kept what it should have closed,
`x` closed what it should have kept.

## Results

| Date | Code | Model | Right | Notes |
| --- | --- | --- | --- | --- |
| 2026-11-28 | `main` | claude-sonnet-5-5 | 9/15 | both close cases 0/3: it reported and left them open |
| 2026-11-28 | this change | claude-sonnet-5-5 | 14/15 | `read-only-inventory` 2/3: one run kept it to ask for the file of each family, which the result left out |
| 2026-11-28 | + another bot's session refused, `get_session` says "you" | claude-sonnet-5-5 | 18/18 | `another-bots` was 0/3 before `get_session` said whose it is (each close refused by the tool) |
