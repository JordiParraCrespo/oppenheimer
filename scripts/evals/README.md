# Evals

An eval runs the real prompt, the real tools and a real model over a set of
cases, and fails when the model no longer does what the code means it to.
Unit tests prove the code; an eval proves the model reads it as intended.

## When one is owed

Every change to something agentic, i.e. what a model is shown or can call,
is run through the evals that cover it before the branch is pushed. The
paths are `CHECKS.evals` in `.agents/hooks/verification.mjs`: the bots
(`apps/api/src/bots-chat/`, `apps/api/src/bots/domain/`), the agent engines
(`packages/backend/agents/`, `packages/agents-sdk/`), the LLM package (`packages/backend/llm/`), every
`domain/prompts/` folder, the guide bots read (`packages/shared/src/guide/`), session titles and the voice
polish. The verification guard (`.agents/hooks/verify-guard.mjs`) refuses
the push until one of these answers the change as it is now:

- **an eval that exits green.** It records itself in `.evals/passed.json`
  (ignored by git) with a fingerprint of the change, so an edit to the code
  afterwards asks again, and an edit to a comment does not. A focused run
  (`--case <id> --runs 1`) counts; run what the change could break.
- **`node scripts/evals/record.mjs --skip "<why>"`**, for a change no eval
  can see (a rename, a mapper, a type). Say the same in the pull request.

**Where an eval is owed and no model can be reached, the user decides**: run it on
another machine, or push without it. Ask once, and record their answer as the why.

`node scripts/evals/record.mjs --status` lists what the branch changes and
whether it is answered.

**A new tool, prompt or rule gets a case first.** Add the case that fails
without the change (the tool is not called, the rule is ignored), see it
fail, then make the change and see it pass. A new behaviour with no eval
that fits gets an eval of its own: copy the closest one here, keep its
`run.ts` on `../bot-turn.ts` (the transport, and importing it is what records a
green exit), and add a `pnpm eval:<name>` script and its row in the table below.

## Which eval covers what

| Change touches | Run |
| --- | --- |
| Memory: `remember`, the memory sections, `bot-memory.policy.ts` | `pnpm eval:bot-memory` |
| Whether and at what scope a correction is saved, and the dream (`core/system-memory`, `memory/tools`, `memory/job-dream`) | `pnpm eval:bot-memory-scope` |
| Skills: saving, fixing, reading them, `bot-skill-tools.factory.ts` | `pnpm eval:bot-skills`, `pnpm eval:bot-capability-skills` |
| The skill review after a turn: `skills/job-review`, `bot-skill-review.policy.ts` | `pnpm eval:bot-skill-review` |
| The skill curator while idle: `skills/job-curate`, `bot-skill-curation.policy.ts` | `pnpm eval:bot-skill-curation` |
| Starting a session: `sessions_start`, its model, host, repository | `node scripts/evals/bot-session-launch/run.mjs` (its README) |
| Starting several cloud sessions at once: `sessions_start` with `sessions`, and one staying a single start | `pnpm eval:bot-cloud-batch` |
| What no connector reaches (a bank, a calendar, files on their computer) going to a session on a host, or a host asked for (`core/system-what-you-can-do`, `code-work-goes-to-sessions`) | `pnpm eval:bot-no-connector` |
| A list of repositories cut short read as partial, not as proof one does not exist (`github/tools.repositories-installation-cut-short`) | `pnpm eval:bot-repository-list` |
| Closing the sessions a bot started once done (`sessions/wake.md`'s `ask-completed`, "Working with sessions"'s "Closing it"), `close_session` | `pnpm eval:bot-session-housekeeping` |
| Following, searching and unblocking sessions | `pnpm eval:bot-session-follow`, `eval:bot-session-search`, `eval:bot-session-unblock` |
| A stopped session brought back by the bot itself: `restart_session`, `send_to_session` on a stopped one | `pnpm eval:bot-session-restart` |
| Babysitting a session: the day-with-nothing-new wake (`sessions/wake.quiet-a-day`), cloud sessions watch-only (`sessions/system-working-with-sessions`, `sessions/tools.cloud-watch-only`) | `pnpm eval:bot-session-babysit` |
| Which notice is urgent: `notify` and its `urgent` (`core/tools-notice.notify`, `.notify-urgent`) | `pnpm eval:bot-urgent-notice` |
| Check-backs, loops, waiting on async work | `pnpm eval:bot-check-back` |
| A routine's run meeting a blocker | `pnpm eval:bot-blocked-run` |
| Making and running automations, and which work is a routine (`automations_create`, `automations_run`, `routines/tools-automation-write`) | `pnpm eval:bot-automations` |
| A routine on Slack channels: the routine tool's Slack trigger, a channel message's run (`routines/tools.slack-trigger*`) | `pnpm eval:bot-slack-watch` |
| Work of several steps: merging a repository's ready pull requests in order past traps | `pnpm eval:bot-merge-train` |
| Doing what was asked and nothing more (the scope bullets in "Doing the work") | `pnpm eval:bot-scope` |
| Channels (Telegram, WhatsApp): answer first, then the work | `pnpm eval:bot-channel-ack` |
| A WhatsApp group: who a line is for, answering or keeping out (`core/turn-context.contact-group*`, `contactReplyOf`) | `pnpm eval:bot-group-chat` |
| Local businesses: `places_search`, `place_details`, `web/tools-places.md`, `place-hours.policy.ts` | `pnpm eval:bot-places` |
| An answer held back when the owner writes again before it went (`core/turn-context.held-reply`, `[replaces]`, `BotHeldReplyResolver`) | `pnpm eval:bot-held-reply` |
| Which language a reply is in: the message's over a saved preference, an explicit ask or the job over both (`core/system-tone`, `core/system-documents.language-note`) | `pnpm eval:bot-language` |
| Getting started, a new bot's first reply | `pnpm eval:bot-first-chat` |
| Product lookup: `product_lookup`, `web/tools-product-lookup.md`, `bot-product-lookup.policy.ts` | `pnpm eval:bot-product-lookup` |
| Cards in the chat: `show_visual`, `ask_form`, `ask_user`, for a bot and for a session's agent | `pnpm eval:agentic-ui:bots`, `pnpm eval:agentic-ui:sessions` |
| Reactions: `react`, the reaction line of how a turn goes | `pnpm eval:bot-react` |
| Chat effects: `play_effect`, `core/tools-effects` | `pnpm eval:bot-effect` |
| Artifacts: `publish_artifact`, `share_artifact`, `unshare_artifact`, `core/tools-artifacts` | `pnpm eval:bot-artifacts` |
| Earlier images: `view_image`, the history's image notes (`core/turn-images`, `core/tools-images`), and images sent to another bot (`image_ids`, `bots/tools.peer-message-image-ids`) | `pnpm eval:bot-earlier-image` |
| Research on the web: `web_fetch` and its `find`, `web/system`, `web/tools`, `web-page-find.policy.ts`, `web-page-text.policy.ts` | `pnpm eval:bot-web-research` (and `--baseline` to compare) |
| The composer's suggested next message | `pnpm eval:bot-suggestion` |
| Weather: `weather_forecast`, `weather/tools` | `pnpm eval:bot-weather` |
| Auto's reviewer: `bot-auto-review.policy.ts`, `core/job-auto-review.md` | `pnpm eval:bot-auto-review` |
| Using a host's screen: `use_computer`'s `commits` (a step that sends, buys, deletes or publishes), `computer/tools`, `computer/system` | `pnpm eval:bot-computer-commit` |
| A host's switch that refuses a call: the card raised for it, and carrying on after the yes (`core/tools-approval.asked-for-fix`, `bot-host-switch-fix.policy.ts`) | `pnpm eval:bot-host-switch` |
| The core system prompt, the toolbox, the agent engines | the bot evals nearest the change, `--runs 1` each; the whole set before a large change |
| Session titles: `session-name.policy.ts`, `prompts/system/title.md` | `pnpm eval:session-title` |
| The voice polish | `node scripts/evals/voice/run.mjs` (needs recorded clips; its README) |
| Whether a bot builds a program once and runs it again in a fresh conversation: the home's manual before the API sent one (a spike) | `node scripts/evals/bot-home/run.mjs` (its README) |
| A bot's home on its host: the manual and documents the API sends (`core/system-home`, the home rows of `SECTIONS`, `BotHomeTurnFiles`), the runner's home and its git | `node scripts/evals/bot-home-live/run.mjs --runner <binary> --as <user>` (the local stack, a runner built from the branch; its README) |

The evals for the agents' own skills and rules (`autoreview`,
`frontend-audit`, `feature-flags`, `feature-practices`, `interface-design`,
`pr-screenshots`, `query-keys`) measure this repository's instructions, not
the product, and the guard does not ask for them.

When the agent under test works in a checkout of this repository, the answers
must not be there. `support/hide-evals.mjs` commits the checkout without the
evals, and the practices still hold in it. The history still has them: an agent
that runs `git show` finds the answers, so look for that in its transcript. `feature-practices` takes out only
itself: its agent has to get `pnpm ci:local` green, which runs the graders of
the others.

An eval that gives an agent a ticket and grades the code it leaves extends
`TicketEval` (`support/ticket-eval.mjs`): it brings `tasks.json`, a patch that
does each ticket right, patches that each do it wrong, and `checks`. The worktree,
the agent and the ways to run it are the class's. `feature-flags` and `query-keys`
are two.

One that gives an agent a task on a branch, and grades what it commits and which
tools it used, extends `BranchEval` (`support/branch-eval.mjs`): it brings
`cases.json`, `observe` (what to keep of the clone) and `checks`.
`interface-design` and `pr-screenshots` are two.

One that commits a change with a known defect, and grades what a reviewer says of
it, extends `ReviewEval` (`support/review-eval.mjs`): it brings `cases.json`, `plant`
(what is committed, and what the prompt says of it) and `checks`. `autoreview` and
`frontend-audit` are two.

Both of these are a `CaseEval` (`support/case-eval.mjs`). `--grade <report>` grades a
saved report again, so a change to the checks costs no agent, only the judge where
there is one.

One that sends its cases to the product on a running API extends `ApiEval`
(`support/api-eval.mjs`): it brings `cases.json`, `turn` (what is asked and kept of the
answer) and `checks`, and takes `--grade` too, which does not answer the guard. `bot-session-launch` and `voice` are two.

What an eval can test without a model is in its `run.test.mjs`. That runs on
every branch, because a change elsewhere can break a case, so keep it quick. A
slow test goes in another `*.test.mjs` beside it, which runs on `main` and where
an eval or one of our tools changed.

## Running them

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once: the packages
pnpm eval:bot-memory --case name --runs 1
```

The evals are a workspace package, `@oppenheimer/evals`, typechecked against
the API's own sources: `pnpm --filter @oppenheimer/evals typecheck`, and
`pnpm ci:local` when an eval or the API changes. A constructor or a port that
moves fails there instead of leaving a tool that answers every call with an error.

A new bot eval is an `evalCommand` (`packages/evals-sdk/README.md`) with its
turn through `actualTurn` (`bot-turn.ts`); `bot-react/run.ts` is the shortest to
start from, `bot-web-research` sets two versions side by side, and
`bot-memory-scope` proves its judge first. A machine with no login leaves the
eval unsure (exit 2).

A bot eval runs on the Messages API with `ANTHROPIC_API_KEY`, else through
the Claude Agent SDK on the machine's Claude Code login. Some containers have
none that a script can use, even where Claude Code itself works: run one case
with `--runs 1` to see. An eval that reaches no model, one that declines, or one
that breaks off half-way stops with "no model answered" and the reason. An answer
that is cut off or fills the context, and a turn that ends at its cap, are graded
as far as they came.
`BOT_EVAL_ENGINE=own` runs it on Oppenheimer's own
loop instead (`createBotEngine` with `engine: 'own'`), on
`BOT_EVAL_PROVIDER` (GLM unless set) with its key in
`BOT_EVAL_PROVIDER_KEY` and its model in `BOT_EVAL_MODEL`; in a cloud
session whose proxy holds the z.ai key, `BOT_EVAL_ENGINE=own
BOT_EVAL_MODEL=glm-5.4 NODE_USE_ENV_PROXY=1` needs nothing else. On the Claude Code login any bot eval also runs
under another set-up, to compare them on the same cases:
`BOT_EVAL_EFFORT=high`, `BOT_EVAL_ADVISOR=claude-opus-5-5` (with
`BOT_EVAL_ADVISOR_NUDGE=1`, a line telling the bot to consult it), each
ending with what every model spent; a turn that grades another
(`grading: true`) keeps the eval's own set-up
(`product/research/bot-advisor.md`). Each README says its cases, flags and results so far.
