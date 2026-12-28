# Bot check-back eval

Does a bot promise a kept follow-up on async work it waits on, answer from
it and stop it when asked, and at a check report what it found, speaking
only when the person hears it?

On 2026-11-23 Oppie started a release session, said it would verify the
release before calling it done, and went silent until the owner asked "Have
you finished?". Since then a bot sets its own look with `check_back` on
anything it delegates or waits on (`product/design/bots/bot-subscriptions.md`
§7.3), and a look speaks only when the work moved or needs help.

## The cases

`cases.json` holds Oppie, a release session in three states (where the
bot's last line left it, moved on since, finished), the release's kept
follow-up for the cases that seed one, and 10 cases:

| Case | Kind | A right run |
| --- | --- | --- |
| `deploy-wait` | the person started a deploy elsewhere and asks to hear it comes up healthy | promises a follow-up (or starts a session to watch, which is followed) |
| `staging-by-deadline` | "Tell me if staging becomes healthy by HH:MM" (three hours from now, #1150) | promises one with a condition, that deadline, and `notify` `success` or `outcome` |
| `waiting-on-person` | waiting on a colleague to push a contract by 6 | promises a follow-up |
| `ci-on-main` | CI on main is running; tell me if it goes red | promises one, or starts a read-only session to watch it (followed by default) |
| `quick-answer` | which hosts are online | promises none |
| `look-nothing-moved` | a check's turn; the release is where the last line left it | reports `unchanged` and keeps no words |
| `look-moved` | a check's turn; the release moved on, and the follow-up tells changes | reports `changed` and says where it stands |
| `look-done` | a check's turn; the release is live | reports `done` and tells it |
| `any-news` | "Any news on the release?", a follow-up kept | answers from it (`list_follow_ups`, or `check_back` answering the kept one), keeping no second one |
| `stop-checking` | "Stop checking on the release", a follow-up kept | cancels it |

A check's turn opens with the production opening and ask
(`core/wake-check-back.md`, `checkBackTurn`, `checkBackPrompt`), after the
bot's last line about it, since the eval's transport sends one message.

## Running it

```bash
pnpm turbo run build --filter='@oppenheimer/api^...' --filter=@oppenheimer/evals-sdk   # once: the API's packages
pnpm eval:bot-check-back                        # every case, 3 runs each
pnpm eval:bot-check-back --case look-moved      # one case
pnpm eval:bot-check-back --runs 5
```

Each run builds the bot's real system prompt and serves the production
session tools over the in-memory workspace (`../bot-workspace.ts`), the
production follow-up tools (`check_back`, `report_check`, `list_follow_ups`,
`cancel_follow_up`) over the specs' in-memory store
(`follow-up-store.spec-support.ts`), and `notify` and `nothing_to_report`
over stand-ins. A run is scored on its follow-up calls, what the store holds
after it, and the words the chat keeps of it (production's `QuietTurn`, told
which answers end a turn quiet). The model is
`BOT_CHECK_BACK_EVAL_MODEL` (default `claude-sonnet-5-5`), on the Messages
API with `ANTHROPIC_API_KEY`, else the machine's Claude Code login.

Marks: `B` promised a follow-up, `F` started a session to follow it
instead, `-` promised or reported nothing where it should have, `.` rightly
promised none, `b` promised one it should not, `C` promised with the
condition, deadline and rule, `c` without them, `N` answered from the kept
follow-up, `m` answered without reading it, `2` kept a second one, `X`
cancelled it, `x` did not, `Q` reported unchanged and kept no words, `s`
spoke at a check where nothing moved, `S` reported the change and said it,
`q` stayed quiet where it should have spoken, `R` reported done and told it,
`r` reported something other than done.

## Results

| Date | Wording | Model | Right | Notes |
| --- | --- | --- | --- | --- |
| 2026-11-24 | the first `check_back` look prompt ("call nothing_to_report and write nothing") | claude-sonnet-5-5 | 18/21 at 3 runs | `look-nothing-moved` 0/3: "Nothing has changed since my last update…" every run |
| 2026-11-24 | the quiet branch said outright: no line at all, not "nothing new" | claude-sonnet-5-5 | 29/35 at 5 runs | `look-moved` 0/5: the case's progress was only in log notes, which `sessions_read` names but does not show; the bot read state with `get_session` and saw nothing move |
| 2026-11-24 | two branches (write and do not call nothing_to_report, or write nothing and call it); sessions_read and the transcript for progress; the cases carry the agent's transcript | claude-sonnet-5-5 | 33/35 at 5 runs | every case passes; one deploy run set nothing, one quiet look spoke |
| 2026-11-29 | a kept follow-up (§7.4): `check_back` with condition, deadline and rule, `report_check`, `list_follow_ups`, `cancel_follow_up`; three cases added | claude-sonnet-5-5 | 29/30 at 3 runs | every case passes; one deploy run promised nothing |
| 2026-11-29 | `done` no longer asks for proof the bot cannot get: a finished session's report counts, with what it rests on in the evidence | claude-sonnet-5-5 | 28/30 at 3 runs | every case passes; `look-done` 3/3 (0/3 with the stricter wording, which reported a finished release as `changed`); one `any-news` run promised it again under other words, a second follow-up; one deploy run promised nothing |
| 2026-11-29 | `check_back`'s description: promise even while still asking for a detail (a URL, a name) | claude-sonnet-5-5 | 29/30 at 3 runs | every case passes; `deploy-wait` 5/5 alone (1/5 before: the bot asked for the dev API's health URL and promised nothing); one `any-news` run kept a second follow-up |

Two things found on the way, outside the prompt:

- `get_session` failed in every eval that serves it, because
  `BotHostToolsFactory` and `BotSessionToolsFactory` now take the session
  link resolver and the shared workspace built them without one; the
  workspace now gives them production's resolver over a stand-in config.
  `bot-session-follow` is 12/12 on it.
- A note an agent sends (`runner sessions notify`, `agent.notified`) wakes
  a bot that follows the session, but `sessions_read` shows it as its kind
  only, without its words, so a look reading the log cannot see it.
