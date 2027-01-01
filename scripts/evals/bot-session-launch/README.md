# Bot session launch eval

Does a bot start the session the person asked for? A bot once answered
"I can't choose the model when I start a session. Each host uses whatever
its Claude Code is set to." That was true then: `sessions_start` took no
model. Since 2026-11-10 it takes everything the console's composer offers:
`model` (a catalog id or a name such as "Opus 5.5"), `effort`, `permission`
and `base_branch` (`sessions_start`).

The unit specs prove the tool does the right thing with those fields
(`apps/api/src/bots-chat/modules/work/__tests__/bot-session-launch.policy.spec.ts`,
`bot-session-text.policy.spec.ts`, `bot-session-tools.factory.spec.ts`).
This eval proves the other half, which only a model can: that a bot,
reading the person's words through its real prompt and tools, passes them.

## How it works

Each case in `cases.json` is one message. The runner, for each:

1. clears the bot's conversation (`DELETE /v1/bots/:id/conversation`);
2. sends the message (`POST /v1/bots/:id/messages`), as the chat does;
3. waits for the turn's first Needs input card, which has to be `sessions_start`'s
   (`GET /v1/bots/:id/approvals?status=pending`), or for the turn to end;
4. grades the card, then answers it `stop`, so nothing ever starts.

The card is the server's own reading of the call: the model resolved from
the catalog, the effort, the permission and the branch, in words ("Start
Claude Code (Opus 5.5, high effort) on build-02 in acme/app …"). A case
passes when:

- `card`: the card says each of these;
- `input`: the call carries each field with exactly this value;
- `absent`: the call carries none of these, so nothing the person did not
  ask for (an escalation to full access above all) rides along;
- `refused`: no card was raised (the tool refuses an unknown model before
  one), and the bot's reply names one of `mentions` without claiming the
  model cannot be chosen.

## Running it

You need a running API (`node scripts/stack/stack.mjs up`, or any
deployment), and on it:

- a bot whose model provider has a key, set to **Auto**, so
  `sessions_start` raises a card instead of starting a session. A bot under
  Full access fails every case, by design;
- a project the bot can see with at least one repository, and a home host
  for the bot or a default host on the project (it need not be online: the
  card is raised before anything reaches the host);
- an API token with `bots:write`.

```bash
pnpm turbo run build --filter=@oppenheimer/evals-sdk   # once
export BOT_EVAL_TOKEN=…        # an API token with bots:write
export BOT_EVAL_BOT=…          # the bot's id
export BOT_EVAL_PROJECT=…      # the project's name, as the person would say it
node scripts/evals/bot-session-launch/run.mjs
node scripts/evals/bot-session-launch/run.mjs --case model-and-effort
node scripts/evals/bot-session-launch/run.mjs --runs 3
node scripts/evals/bot-session-launch/run.mjs --grade <report>   # the checks again, without the bot
```

`BOT_EVAL_API` points it elsewhere (default `http://localhost:3000/api`).
The run clears the bot's conversation once per case, so use a bot kept
for evals, not one whose chat you want to keep.

Each thing a case asks for ("How it works") is a check, and so are that a card was
raised, unless the case is `refused`, and that nothing started without one. A case
passes when all of them are right in every one of its runs. A run the API did not
answer is unsure; where that leaves a case undecided and none failed, the exit code is 2.
It prints each run, with why it is wrong, and writes everything the bot
did to `reports/` (git-ignored). Run it again with `--runs` after
changing the bot's prompt (`bots-chat/domain/tools/bot-prompt.policy.ts`) or
`sessions_start`'s description, and on each provider and model bots run on:
a pass on one model says little about another.

The grader's tests are `run.test.mjs`, run by `pnpm ci:local` in the lint job.
