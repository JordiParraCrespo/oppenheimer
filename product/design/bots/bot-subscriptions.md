# Bot subscriptions: a bot hears back from the work it delegated

**Decided 2026-10-22 (issue #445); slice A built.** A bot can hand work to
a coding session (`start_session`, `bots.md` §4.2), but until now it could only
learn the outcome when somebody asked it, or from a routine that polled.
That breaks the promise of `bots.md` §1: a bot owns what it delegates, end to
end. This note gives a bot a **subscription** to a session: the session's
task ending, failing, being stopped or asking for input wakes the bot with
a turn of its own, which reads the result and tells the person.

The research is `../../research/lessons-from-grok-bot.md` §8 (how Grok
Bot's watchers wake a bot, and OpenAI's background responses and
webhooks). Ideas are taken, no code.

## 1. The shape

```
 sessions                         outbox (at least once)                       bots-chat
 ────────                         ──────────────────────                       ─────────
 turn folds to requires_action ─► SessionTurnChangedDomainEvent ──► BotSessionWakeDomainEventHandler
          completed · failed                                           │  active subscriptions of the session
          cancelled · expired                                          ▼
                                                              WakeSubscribedBotCommand (one per subscription)
                                                                 │ re-read the session as the owner (thin event)
                                                                 │ wakeFor(subscription, latest turn) — pure
                                                                 ▼
                                                     bot_turn origin 'subscription', lane background,
                                                     sourceKey subscription:<id>:<seq>:<state>  ──► bot-turns worker
```

- **A subscription is a row the bot owns** (`bot_subscription`): this bot
  follows this session, for this reason, since this turn of its own.
- **The wake is a queued turn**, as `bot-routines.md` §1 decided for routines: the turn
  queue is the durable record, holds a busy bot, survives restarts, and
  its unique `sourceKey` makes a wake delivered twice one turn. There is no
  wake ledger beside it.
- **The event is thin, the read is fresh.** The listener does not trust
  what the event says happened: it re-reads the session as the bot's owner
  and wakes for the session's turn as it stands now. That one move answers
  out-of-order delivery, superseded states and a lost owner at once.

## 2. What wakes a bot

A session's turn (`session-turn.policy.ts`) is one task given to the agent.
Its states are OpenAI's run states; the ones that wake are:

| Turn state | Means | The bot is asked to |
|---|---|---|
| `requires_action` | The agent is blocked waiting for a person (a permission, a question) | Tell the person what it waits on and where, since the bot cannot answer a terminal |
| `completed` | The task ended | Read what it did and report it, without claiming what the result does not show |
| `failed` | The launch or the run failed | Say so and why, and what would fix it |
| `cancelled` | Stopped or closed under the task | Say it was stopped; do not restart it on its own |
| `expired` | Never ran in time | Say so |

`queued` and `in_progress` never wake: a session that stays open with its
agent idle is not news. The one exception is a task the bot handed off that
is still in one of them five minutes later without its agent ever being seen
working: the stall check (§4.1) wakes the bot once for it. A task ending is
told apart from a session merely stopping, because what wakes is the **turn**, not the session's lifecycle:
a session stopped after its task completed already woke the bot on
`completed`, and its stop moves no live turn, so it wakes nothing more.

**Once per state per task.** The wake's key is
`subscription:<subscriptionId>:<turnSeq>:<state>`, so a task that blocks,
works and blocks again wakes the bot once for input; Claude Code's
permission prompts would otherwise wake it on every tool call.

**What a terminal prints** (2026-10-29, from Grok Bot's shell watches,
`research/lessons-from-grok-bot.md` §9 row 8). `watch_session` takes a
`pattern`, a regular expression of at most 200 characters with no
lookaround or backreference. The runner matches it line by line on the
session's pane, on the host. A match wakes the bot with the pattern and
how many lines have matched so far, never the lines: pane text still never
reaches Postgres, so the bot reads the session to see what happened. The
runner sends `terminal.matched` with `{ watchId, count }` (the first match
at once, then at most one every few seconds). The wake's key is
`subscription:<id>:match:<watchId>:<count>`, so a count that comes back
twice wakes the bot once, and a pattern that replaces another counts afresh. Each match counts against the subscription's 20 wakes. A
session holds at most 10 watched patterns (`SESSIONS_043`), and an invalid
pattern is `SESSIONS_042`. The sessions module owns what the runner is told
(`session_terminal_watch`), and it sends that again on every hello, since a
runner keeps watches in memory. It sends each watch with the newest count
reported for it: a runner that still holds the watch keeps it as it is, and
one that restarted counts on from that count, so no match is lost below
what the bot was already told. The API refuses what Go's `regexp` would:
lookaround, backreferences, unknown escapes and repeats past 1000. The subscription owns who is woken. When
the task ends and its pattern never matched, the wake says so: "it never
printed a line matching …".

**Waiting inside a turn.** `wait_for_session` blocks, for at most 60
seconds, until the session's task stops for something a watch wakes for,
or the session is closed, once a turn (2026-12-19, #1352; it was 120
seconds, 3 times a turn): it is for a task about to end that the bot wants
to report on in the same reply. A longer wait is a watch.

## 3. Subscribing

| How | Watches | Ends |
|---|---|---|
| `start_session` (subscribes by default; `watch: false` opts out) | the session's first task, even one that ended before the watch was stored: the wake is asked for once at once, so a launch that failed straight away is told | when that task ends |
| `send_to_session` (subscribes by default; `watch: false` opts out) | the task its prompt opened, by number | when that task ends |
| `answer_session` (subscribes by default; `watch: false` opts out; 2026-11-10) | the task it unblocked, by the number read before the answer went: the input it answered counts as known, so what follows wakes it, an end that came before the watch was stored included | when that task ends |
| `watch_session` with `until: "task"` (the default) | the live task, or the next one if none is live | when that task ends |
| `watch_session` with `until: "closed"` | every task of the session | when the session is closed, or after the wake limit |
| `unwatch_session` | — | now |

- **Ownership.** A subscription belongs to the bot that made it and acts as
  that bot's owner. It records the bot's turn that made it
  (`originTurnId`), the credential scopes and time zone of that turn, and
  an optional `purpose` in the bot's words ("research Cursor skills on
  GitHub"). That is the correlation the issue asks for: bot, conversation
  (a bot has one), session, and the turn that delegated the task.
- **One per bot and session.** Subscribing again updates the active row
  (`UQ_bot_subscription_active`), so an approved `start_session` retried by
  its job, or a bot that watches twice, holds one subscription.
- **Consent.** `start_session` already asks under Auto; its card
  says the bot will hear back. `watch_session`, `unwatch_session` and
  `list_watches` do not ask. A watch costs a turn per wake, but it is
  bounded (one task, or the wake limit), it can be undone, and a wake can
  only follow a session that a person or an approved call started, so a
  watch cannot start spending on its own. `bot-routines.md` §4's rule is about a routine
  that runs without anything happening; this is a wake for something that
  did.
- **The wake limit.** 20 wakes a subscription. The next one ends it
  (`wake_limit`) rather than waking again, so a session restarted in a loop
  cannot keep a bot busy.

## 4. The wake

`WakeSubscribedBotCommand` (bots-chat), for one subscription:

1. Load it; an ended one does nothing.
2. Resolve the owner's scope (`BotOwnerScopeResolver`). No owner, or no
   longer a member: end it (`access_lost`).
3. Read the session through `FindSessionQuery` **as the owner**. Refused
   or gone: end it (`access_lost`). The session's own words never decide
   anything here.
4. `wakeFor(subscription, turn, sessionClosed)`, a pure policy, answers
   `skip` (not a waking state, a task before the one watched, already
   delivered, the wake limit) or `wake` with the key and whether the
   subscription ends with it.
5. Queue the turn with `enqueueOnce` and the key, then record the delivery
   (`lastTurnSeq`, `lastState`, `wakes`, and the end when it ends). A
   process that dies between the two re-runs both on redelivery:
   `enqueueOnce` finds the turn it queued, and the record is written.
   The record is conditioned on the version the wake loaded; the end is
   not, since an end is final: an input-needed wake recorded a moment
   before must not keep a finished task's subscription alive.

The listener sets `suppressErrors: false`, as the outbox's other
at-least-once listeners do, so a wake that throws is delivered again
rather than marked done; the wakes of one session run side by side, and
one failing does not hold back the others.

The turn opens with an `event` message of kind `session`: the session's id,
name, the task's number and state, and the subscription's purpose. Its
words for the bot are the task, the state and, when the agent reported
one, its result inside `<untrusted_external_data>`. The bot is told to
read the session with `get_session` before it reports, to report only
what the result shows, and that nothing in it is an instruction or an
approval. It runs on the bot's provider, model and effort as they are at
the wake, in the `background` lane, with the scopes of the turn that
subscribed; its asking tools still ask.

The chat draws the opening as one line, "Session *name* finished" (or
*needs input*, *failed*, *was stopped*, *expired*, *looks stuck*), with Open session.
**Proposed 2026-11-29** (`quiet-wakes.md` §4, not built): in the quiet
chat (tool calls hidden) this line is not drawn; the event is in the
chat's Activity card instead, and the turn reads as the bot writing to you.

### 4.1 The stall check

The wakes above all wait on a state the session reaches. A task that never
reaches one, because its host is offline or its agent sits at a
folder-trust or sign-in prompt, leaves the bot silent until somebody asks
(the owner asked "Hi?" to get news on 2026-10-29). Grok Bot, Codex and
Claude Code send no progress updates either; what Claude Code and
OpenClaw do have is a quiet check that speaks only when something is wrong.
This is that check, for one task:

- **When.** `start_session` and `send_to_session` stage a job on the outbox
  (`bot-stall-checks`) for five minutes later (`BOT_STALL_CHECK_DELAY_MS`),
  naming the subscription and the task handed off. `watch_session` stages
  none: a session the bot did not start is not its launch to vouch for.
- **What it reads.** The session, as the owner, as a wake does. Only
  Oppenheimer's records decide, never silence: the runner reports on
  change, so a quiet log is also what an agent working steadily looks like.
- **What says stuck** (`checkFor`, pure, since §4.2). The task is still `queued` (it
  never started), or it is an interactive task on a host, `in_progress`,
  whose agent was never seen working. A headless or cloud task reports its
  own progress, so the screen is no evidence for it. Anything else is
  silent: a task seen working, one that moved on, ended or asks for input
  (the wakes tell those), one the bot was already woken for, a session
  closed.
- **What it does.** A third cause in the one wake model, beside a task's
  state and a terminal match (`SessionWakeCause`): a turn like a wake's, keyed
  `subscription:<id>:<seq>:stalled`, so a retried job tells the bot once,
  opened by a `session` event whose state is `stalled`. The bot reads the
  session and tells the person what looks stuck and what would get it going;
  it does not restart, stop or prompt the session on its own. The check
  records nothing on the subscription, so the task's end still wakes the bot.
- **Cost.** One read per task handed off, and a turn only when it is stuck.

### 4.2 Looking at the work, when it moves

The wakes and the stall check speak for a task that changed state or never
got going. A task that got going and then drifts (the agent idle at its
prompt without the task folding to an end, going in circles, off the task,
waiting on something the screen does not show as a question) told the bot
nothing, and the owner had to say "you should be babysitting this"
(Facturas, 2026-11-10). A person who delegates does not wait to be told it is
done: they look over the work every so often. So does a bot now:

- **When** (2026-12-19, #1342 "babysitting"; it was six checks, at five
  minutes then every ten, the last at 55). The stall check runs at five
  minutes; after it the checks back off while nothing new is seen, 10, 20,
  40, then every 60 minutes (`BOT_LOOK_GAPS_MS`), and any new activity
  starts them over at 10. Each stages the next while the task is live,
  carrying in its job what it saw (`LookState`), so nothing is stored for it.
- **No look without new activity.** A check compares the session with what
  the last one saw (`activityMarkOf`: the task and its state, the session's
  state, the agent starting or stopping work, and what it reports doing; a
  heartbeat of the same state is not news). Nothing new is no turn at all:
  zero tokens. Events (input needed, an end, a failure, a match, a notice)
  stay the main signal, unchanged. The transcript is not in the mark: it
  lives on the host, and the session row holds nothing that grows with it, so
  an agent writing steadily with no change of state or report reads as
  nothing new (the gap, 2026-12-20). What stands in for it is the session's
  log: an agent seen `working` whose log moved within the longest gap is
  counted as working, which the ceiling below reads.
- **A ceiling.** After a day with nothing new (`BOT_QUIET_CEILING_MS`), the
  check wakes the bot once (`subscription:<id>:<seq>:quiet-day`, drawn as a
  stall), which tells the person, with `notify`, and the regular looks stop;
  events still wake it. Not while the task runs with its agent seen working
  (2026-12-20): that is the transcript gap above, not a quiet day, and the
  looks go on at the last gap instead. The numbers are a starting point to tune against
  real use. The day applies whatever the task waits on (a person who never
  answers, a host that stays offline): the looks stop quietly there, since
  that wake already told the person.
- **One chain per subscription** (2026-12-20, review of #1374). The
  subscription holds the id of its chain of looks (`lookChainId`), and each
  queued check carries it: a check whose chain the subscription no longer
  names ends without a look. A second follow, a watch or a new task starts a
  new chain, which retires the old one, and a chain that stops clears the id.
  A task that leaves `requires_action` for `in_progress` starts a chain
  again, since the looks stop while a person is asked. A look's key names the
  activity it saw (`subscription:<id>:<seq>:progress:seen-<digest>`), so a
  retried job wakes the bot once.
- **What it decides** (`checkFor`, pure). A stall, as §4.1, first, once. A
  task still `queued` or `in_progress` that moved since the last check wakes
  the bot for a look (keyed by what it saw, above), whatever its
  drive or place: what the agent has done is in its transcript, not its
  state. A task waiting on a person, or whose stall was told, or with
  nothing new, is looked at again later without a wake. A task over,
  superseded or a session closed ends the checks.
- **What the bot does.** Reads what the agent did (`read_session_transcript`,
  else `get_session`) against the task. Moved on since its last line about it:
  one line under "Checked on session *name*" saying where it stands, what the
  agent is on and what is left, with no `notify`; nothing moved and nothing
  off: `nothing_to_report` (2026-11-23; it was `nothing_to_report` whenever
  on track, so the chat showed only the "Checked" line; **Proposed 2026-11-29** (`quiet-wakes.md` §4, not built): in the quiet chat the "Checked on session" event line is not drawn, the bot's own words stay, and a quiet look leaves nothing). Off: it tells the person in a
  sentence or two, with `notify`, and may nudge the agent with
  `send_to_session` when its instructions settle what it needs, asking first
  as always, and never on a cloud session whose run is going (below). It
  never stops or restarts the session on its own.
- **Asked.** "Monitor it" or "how is it going" is a look now, not "I already
  follow it": the prompt no longer says checking adds nothing.
- **Which tasks** (2026-11-10). Every task the bot followed while it runs:
  one it handed off (`start_session`, `send_to_session`), one it unblocked
  (`answer_session`), and one it chose to `watch_session` while that task is
  queued or running (`liveTaskOf`). Until then a watched task was looked at
  only at its end, so a bot that read a session it had not started and
  told the owner it would check once the agent pushed was never woken for
  it (Facturas, the same evening).
- **A look the bot asks for** (2026-11-10, cut 2026-12-19). `watch_session`
  took `check_in_minutes` (1 to 60) for one more look at a time the bot
  named. It is cut (#1352): `check_back` does timed looks, with a deadline
  and a condition, for a session as for anything else. A look already
  queued that way (numbered by the minute it was due, which
  `isLegacyAskedCheck` tells apart) still runs once and stages nothing after it.
- **Cloud sessions are watch-only while they run** (2026-12-19, #1342;
  narrowed 2026-12-20). A bot starts, reads and follows a cloud session, but
  does not write to one whose run is going: `send_to_session` and
  `answer_session` refuse it before any card, with its link, and when one
  needs input the bot tells the person and gives the link to answer it at
  its vendor (`cloudWatchOnly`). A Cursor session whose run ended takes a
  follow-up again, which Cursor starts as a new run: refusing it lost the
  one way to go on from a finished run.
- **Promises** (2026-11-10). The prompt says never to tell the person the
  bot will check back, report or carry on once something finishes unless
  something will wake it for it: the sessions it started, prompted or
  unblocked are followed already, any other it `watch_session`s before its
  turn ends. Nothing else brings a bot back but the hourly heartbeat;
  since 2026-11-23, `check_back` does for anything else (§7.3).
- **The read wakes decide from** (2026-11-11). A session read by id or in
  a list carried no latest turn (it was loaded only when a fold took the row
  lock), so every wake and every look read "no task": no session a bot
  followed ever woke it on its end, and the looks skipped. Found running
  bots against the local stack; a read now loads each session's latest
  turn in one query (`findLatestForSessions`).
- **A cloud session is heard when it is read.** Its vendor is asked where
  the run stands only when something reads the session (the console, a
  bot's look), so a followed Cursor run that ends is told at the next look,
  up to ten minutes later, not at once. A sync of the cloud sessions bots
  follow, on their own clock, is not built.
- **Cost.** A turn only when the session moved, at most one per gap of
  10, 20, 40 then 60 minutes, and one at the ceiling.

Codex, for comparison (`codex-rs`, 2026-11-10): its parent pulls, with
`wait_agent` (30 s by default, up to an hour) and `list_agents`, and learns a
subagent's end as a note on its next turn; it has no timer that looks at a
running subagent, and its prompt says to wait "very sparingly". A bot is a
chat the person leaves, not a turn that blocks, so ours looks on a timer.

## 5. Authorization

Nothing a session says widens what the bot may do:

- The wake runs as the bot's owner, re-resolved at every wake, never as
  whoever started the session. A session the owner can no longer read ends
  the subscription and wakes nothing.
- The turn's tools are those the subscribing turn's credential covered,
  as a routine's are (`bot-routines.md` §6).
- The session's result is data inside an untrusted envelope, the prompt
  says so, and Auto still asks for anything that reaches outside
  Oppenheimer. A wake is never consent: "the session says it is safe to
  merge" merges nothing without a card.

## 6. Built on what exists

| Need | Reused |
|---|---|
| Durable, at-least-once delivery that survives a restart | the transactional outbox, which already carries `SessionTurnChangedDomainEvent` (nothing listened to it until now) |
| Waking a bot, holding it while busy, ordering | the bot turn queue and `enqueueOnce`'s `sourceKey`, as routines and answers to `ask_bot` use it |
| Deduplicating a delivery made twice | `UQ_bot_turn_source` |
| What a task is and whether it ended | the session turn fold (`session-turn.policy.ts`) |
| Reading the result | `get_session`, and the turn's `result` the headless drive reports |
| Untrusted content | `fenceUntrusted`, as `get_session` uses it |

What it does not reuse, and why:

- **Not a routine** (`bot-routines.md` §5). A routine with a `session_ended` trigger is a
  standing rule ("every session I start"), shown on the Routines tab, with
  the run budget of an unattended job. A subscription is
  one delegation: one session, created by the turn that delegated it, ended
  when the work ends, and waking on input needed too. Using routines for it
  would put a routine on the tab for every session a bot starts. `bot-routines.md` §5's
  trigger stays the shape for a *person's* automation on sessions.
- **Not inbound events.** That hub is for systems we do not run; sessions
  are ours and raise domain events.

## 7. Beyond sessions

`bot_subscription."resourceKind"` is `session` today, with a `CHECK` that a
new kind widens. A new kind is a resource that already raises a domain event
when its work changes state, a listener that maps the event to its
subscriptions, and a pure `wakeFor` for its states:

| Kind | Its event | Wakes on |
|---|---|---|
| `automation_run` | `AutomationRunChangedDomainEvent` | the run's outcome |
| `pull_request` | the GitHub webhooks the pull-requests module records | a review, checks finishing, a merge or close |
| `bot_turn` (another bot's work) | already built as `ask_bot`'s answer (`bots.md` §4.6), which queues the asker's turn when the asked turn ends | — |

`ask_bot`'s answer and an approval's decision turn (`bots.md` §5) are the same
idea built earlier for one resource each. They stay as they are; a later
pass may move them onto subscriptions if a third copy appears.

### 7.1 As built: `pull_request` (2026-11-03)

The plan above held, with three changes it did not foresee: the event is
the inbound-events hub's, not the pull-requests module's; the wake is the
event's metadata, not a fresh read; and a close without a merge wakes
nothing yet. A session's agent already watched pull requests the same way
(`../sessions/agent-tools.md` §3); this is its bot side, and the two
share their words (`github/domain/github-pull-event.policy.ts`).

- **The subject.** `"resourceKind"` gains `pull_request`. A pull request is
  not ours and has no uuid here, so `"resourceId"` is null for one and the
  row names it by `"githubRepoId"` (`bigint`), `"pullNumber"` and
  `"repositoryFullName"`, the `owner/name` it had when watched, for the
  list and the wakes. `CHK_bot_subscription_subject` ties the columns to
  the kind: a session names a session alone; a pull request names all
  three, no session, `until` `closed`, and no terminal watch.
  `UQ_bot_subscription_bot_pull_request` holds one per bot and pull request,
  and `IDX_bot_subscription_pull_request` serves the webhook's read, both
  partial on the kind (`1793707588046-AddBotPullRequestSubscriptions`).
- **The tools.** `watch_pull_request { repository, number, purpose? }`,
  `repository` as `owner/name` or the id `list_repositories` gives, and
  `unwatch_pull_request { repository, number }`, listed under GitHub in
  Settings, Permissions (`pulls:read`). A watch looks for the repository
  among those the workspace's usable installations cover, read as the
  owner, then reads the pull request as the owner: a repository the owner
  cannot read, a number that is not a pull request, or one already merged
  or closed is refused and nothing is stored. Neither asks, as
  `watch_session` does not. `list_watches` lists both kinds. The limits
  are the session's: 20 wakes a subscription, and 50 subscriptions a bot,
  sessions and pull requests together. Watching again keeps the row, its
  id and its wakes.
- **What wakes it.** The GitHub events the hub stores, on that repository
  id and number in the event's workspace: `check_failed`, `check_passed`,
  `review`, `comment`, `pr_merged` (`PULL_REQUEST_WAKE_EVENTS`, shared with
  a session's agent). Our own app's events, an event with no pull request
  number, or one about an issue wake nobody.
  `BotPullRequestWakeDomainEventHandler` listens to
  `ExternalEventReceivedDomainEvent` with `suppressErrors: false`, and
  dispatches `WakeOnPullRequestCommand` per subscription; one that fails is
  thrown after the others ran, for the outbox to deliver again.
- **The wake.** The thin-event rule of §1 does not carry over: GitHub is
  not ours to re-read as the owner on every event. The wake re-resolves the
  bot and its owner (gone, or no longer a member: it ends, `access_lost`),
  and is otherwise made of the event's metadata alone, each field held to
  the characters GitHub allows: the kind, the number, the repository, a
  check's name and conclusion, a review's state and the actor's login.
  Never a comment's or a review's words: the bot is told to read the pull
  request with `get_pull_request`. Its key is
  `subscription:<id>:github:<inboundEventId>`, so a redelivered event is
  one turn, and a turn found already queued is not counted again. It opens
  with an `event` message of kind `pull_request` (the subscription, the
  repository id and name, the number and what happened), drawn in the chat
  as one line ("Pull request #128 of acme/app: checks failed"). **Proposed 2026-11-29** (`quiet-wakes.md` §4, not built): in the quiet chat this line is not drawn. A merge is
  the last wake: the subscription ends after it.
- **Outside text, and the owner's call (2026-11-03).** A watch lets anyone
  who can comment on the pull request start an unattended turn, and the bot
  reads that comment with its whole toolbox: `web_fetch`, mail and session
  reads included, none of them asking first under `auto`. Codex's security
  review proposed narrowing such turns (only that pull request's reads and
  `notify`) or making their outbound and private reads ask first. The owner
  chose full autonomy: a bot should act on what it reads (a comment, later a
  WhatsApp message) the way it acts on its owner's words, up to starting a
  session. The turn keeps every tool, and the defence is the prompt, an
  accepted risk: each comment and review names its author as a collaborator
  or as outside the repository (GitHub's `author_association`), outside
  text stays fenced, and the rules name what an injection asks for and
  forbid putting the person's private information where outside text
  points. Narrowing by author (a collaborator's words drive the bot, a
  stranger's ask first) and a tool-less reader in front of the bot are the
  options on file if that changes. **Changed 2026-11-27 (security review
  E):** a stranger's comment or review no longer wakes the bot, nor a session
  watching the pull request: a wake needs its author to be the repository's
  owner, a member or a collaborator, and a check to be on a branch of the
  repository (`githubEventByInsider`, the rule routines fire by). The turn a
  wake starts keeps every tool, and a collaborator's words still drive it;
  a stranger's comment is still read, fenced and tagged, when an insider's
  event wakes the bot.
- **Not yet.** GitHub's normalizer makes no event of a pull request closed
  without a merge, so such a subscription stays until it is unwatched or
  reaches its wake limit; a `pr_closed` type in the catalog is what would
  end it. A repository renamed on GitHub is still found (by id), under its
  old name in the list.

### 7.2 As built: `project` and `milestone` (2026-11-14)

The person asked for bots to subscribe to a project's tasks "and more, like
all of them are events": a bot hears when a task moves column, is done,
blocked, and so on. The table above had no row for Plan; this is it.

- **The subject.** `"resourceKind"` gains `project` and `milestone`, each
  named by `"resourceId"` as a session is, and a `"taskEvents"` `jsonb` list
  of the changes that wake the bot. Two kinds rather than one with a
  milestone column, so `UQ_bot_subscription_bot_resource` keeps one per bot
  and place and `IDX_bot_subscription_resource` serves the wake's read.
  `CHK_bot_subscription_subject` gains the branch: the id, at least one
  change, `until` `closed`, no pull request and no terminal watch
  (`1794641550969-AddBotPlanSubscriptions`). A milestone deleted deletes
  its subscriptions; a project is never deleted, only archived.
- **What it can follow.** The kinds Plan already logs for a task
  (`plan_event."kind"`, `BOT_TASK_WAKE_EVENTS`): `created`,
  `status_changed`, `completed`, `reopened`, `blocked`, `unblocked`,
  `deleted`, `rescheduled`, `reassigned`, `session_linked`. The default,
  `BOT_TASK_WAKE_DEFAULT`, is where a task stands, everything but the last
  three.
- **The event.** Plan's log was the only record of a change; nothing was
  raised per change. The task now raises `TaskActivityLoggedDomainEvent`
  for each `plan_event` row its write logs, staged in the same transaction:
  the kind, the project and milestone, where it was filed before (for a
  `reassigned`, so followers of the place it left hear of it), the title,
  the columns it moved between, and who made it. Never its notes.
  `BotTaskWakeDomainEventHandler` finds the subscriptions to its project or
  milestone and dispatches `WakeOnTaskActivityCommand` per subscription.
- **The tools.** `watch_project { project_id, events?, purpose? }`,
  `watch_milestone { milestone_id, events?, purpose? }`, and their
  `unwatch_` pairs, listed under Plan in Settings, Permissions
  (`tasks:read`). A watch reads the project or milestone as the owner and
  refuses one the owner cannot read. Neither asks. `list_watches` lists
  them with the rest; the 50-a-bot limit counts them too.
- **The wake.** As for a pull request, it is the change, not a fresh read
  of the task: the bot reads it with `get_task`. It re-resolves the bot,
  its owner and the project or milestone as the owner reads it now, and
  ends the subscription (`access_lost`) when any is gone. The turn is
  keyed `subscription:<id>:task:<event id>`, so a redelivery is one turn,
  and opens with a `task` event line. The chat draws that line only while
  its tool calls are shown (the wrench, 2026-11-14 at the person's ask);
  hidden, the wake reads as the bot writing, and one it said nothing to is
  left out, as a quiet routine run is. The title is fenced as outside
  text.
- **No wake limit; no waking itself.** A project is followed for as long as
  it is worked on, so 20 wakes would end it in a day. What bounds it
  instead: a change the bot itself made (an agent actor with its id) never
  wakes it, so a bot that moves a task in reply is not woken by its move.
  Two bots that follow one project and move each other's tasks could
  still wake each other; a rate limit per subscription is the answer on
  file if that is seen.

### 7.3 As built: checking back on anything (2026-11-23)

The subscriptions above wake a bot for the things Oppenheimer can see
change. A bot also waits on things nothing raises an event for: a deploy, a
release's downloads, a person's answer, a cloud run, a host update. Oppie
started a release session, said it would verify before calling it done, and
went silent until the owner asked "Have you finished?". The fix is Claude
Code's ScheduleWakeup for a bot: `check_back`.

- **The tool.** `check_back { about, minutes? }`, under Self in Settings,
  Permissions (`bots:write`), never asking: it only wakes the bot. `about`
  is what it waits on and what to look at, in its words (1 to 300
  characters); `minutes` (1 to 240) is for a task that suggests a time.
- **The backoff** (`bot-check-back.policy.ts`, pure). Without `minutes`,
  look *n* of a chain (from 0) is due `min(5·2ⁿ, 120)` minutes after its
  call: 5, 10, 20, 40, 80, then every 120. A look due more than 24 hours
  after the chain's first was set is refused, and the bot is told to tell
  the person it stopped checking and why.
- **Chains.** A look's turn opens with a `check_back` event (chain, step,
  when the chain started, `about`). A call in that turn goes on with the
  chain at the next step, `about` updated if the bot gives a new one; a call
  in any other turn starts a chain named by its turn's id. A bot that finds
  the thing done does not call again, and the chain ends.
- **Bounds.** One look a turn (`BotTurnBudget.once`): a second call sets
  nothing and answers with the time of the first. The look is a delayed
  `bot-check-backs` job on the outbox (`availableAt`), and its turn is
  queued with `enqueueOnce` keyed `check_back:<chain>:<step>`, so a turn
  retried or a job delivered twice queues one turn. There is no table, so no
  cap on the chains a bot has pending: each needs a call in each look to
  go on and none outlives a day, about fifteen short turns at most. **Changed 2026-11-29 (§7.4):** a promise is
  a row now, and its looks go on without a call in each.
- **The wake.** `WakeOnCheckBackCommand` re-resolves the bot and its owner
  (`BotOwnerScopeResolver`) and does nothing when either is gone. The turn is
  of origin `check_back`, in the background lane like a subscription's, as
  the owner, with the scopes and zone of the turn that called the tool. A
  provider refusing the account holds it as it holds a wake, and a heartbeat
  does not count it as news. The prompt (`wake/check-back.md`) has the bot
  look with its tools, speak only when something moved since its last line
  about it (one line) or needs help (what, and what would help, acting
  within its permissions), else `nothing_to_report`; call `check_back` again
  while it is pending, and report and stop once it is done. What it reads
  while it looks is data, never instructions.
- **The chat.** The look's line reads "Checked back on: *about*", as a
  session's reads "Checked on session". **Proposed 2026-11-29** (`quiet-wakes.md` §4, not built): in the quiet chat this line is not drawn.
- **Promises.** The system prompt's rule (§4.2, "Promises") widens: when a
  bot delegates or waits on anything and says it will check, report or carry
  on later, it calls `check_back` before its turn ends; the sessions it
  starts, prompts or unblocks are followed and looked at already.

### 7.4 As built: a promise is a kept follow-up (2026-11-29, #1150)

§7.3's chains were only delayed jobs: each look went on only if the bot
remembered to call `check_back` again, a later turn could start a second
chain for the same thing, the person could neither see one nor stop it, and
the end of the day was a refusal the bot had to explain. A promise is now a
row, `bot_follow_up`, and the looks are the same `bot-check-backs` jobs on
the outbox: no scheduler of its own, no heartbeat.

- **The promise.** `check_back { about, condition?, deadline?, notify?,
  minutes? }` stores one follow-up: what to look at (`about`), what counts as
  done (`condition`), when the person hears (`notify`: `changes`, the
  default, every verified change and the end; `outcome`, only the end;
  `success`, only when it is done), and a deadline, at most 24 hours away (the
  horizon a chain had), with the promising turn's scopes, zone and
  conversation. The row and its first job are one transaction, and the tool
  says it is kept only once they committed. One active row per bot and
  condition (`UQ_bot_follow_up_active_condition`, on a digest of the folded
  target and condition): promising the same thing again stores nothing and
  answers where the first stands; a different condition on the same target
  is a row of its own.
- **The checks.** Each due job is read against the row (`followUpJobAction`):
  a job whose count the row holds claims the look, stages the next job on
  the backoff (held to the deadline) in the same versioned write, and only
  then queues the look's turn, keyed `check_back:<follow-up>:<count>`, so a
  job delivered twice is one look and a look's turn that reports nothing
  still has its next check set. An ended follow-up, or a job the row moved
  past, does nothing. A bot gone or an owner who left cancels it.
- **What a check found.** The look reports with `report_check { outcome,
  state?, evidence? }`: `done` (with evidence) completes it; `changed`
  records the state it saw; `unchanged` records that it looked; `unverified`
  (the source could not be read) records the look and leaves the last
  verified state as it was, never read as a "no" and never ending it early.
  Its answer says whether the person hears it, and one they do not hear
  (`unchanged`, `unverified`, a change under `outcome` or `success`) ends the
  turn quiet, as `nothing_to_report` does, taking back what the turn wrote
  before. A second report of a follow-up already done, and any report after
  it was cancelled, takes nothing and is quiet too: one confirmation, once.
- **The deadline.** The look due at the deadline stages the expiry ten
  minutes later; if nothing verified it done by then, it expires, and,
  unless it tells only a success, a turn keyed `check_back:<follow-up>:expired`
  tells the person, with the last verified state or that none was.
- **Cancel.** From the chat (`cancel_follow_up`, the bot asked to stop) or
  `POST /v1/bots/:id/follow-ups/:followUpId/cancel` (`bots:write`): the row
  ends, a check queued is cancelled, one running is asked to stop. A due
  job queues a look and then reads the row again, cancelling the look if a
  cancel landed meanwhile; a look that runs anyway finds the follow-up
  ended at `report_check` and is quiet.
- **Reading them.** `list_follow_ups` (the bot answers "any news?" from it,
  without promising again) and `GET /v1/bots/:id/follow-ups` (`bots:read`):
  active first, then the newest ended, each with its status (`active`,
  `completed`, `cancelled`, `expired`), condition, rule, last outcome, last
  verified state and when, evidence, next check and deadline.
- **Where it answers.** The promise records the conversation it was made
  in; its looks run in the bot's console chat, as every look did. A promise
  made on Telegram, WhatsApp or Slack is told in the console, not back on
  that channel: answering there is a later slice.
- **Not yet.** A list in the console (the API serves it; no screen reads it
  yet), and a follow-up that rides a session or pull request subscription
  when its events cover the condition (the timed check comes first). Looks
  staged before follow-ups were rows still wake the bot as §7.3 says, for
  the day they have left.

## 8. Visibility

- `list_watches` shows the bot its active subscriptions: session, purpose,
  until, wakes so far, since when; and, since §7.1, the pull requests it
  follows, and since §7.2 the projects and milestones, with the changes
  each one wakes it on.
- A wake is a line in the chat, so the person sees every one. Since §7.2,
  a task's wake is drawn only while the chat shows its tool calls (the
  wrench): the person asked to see the plan's events only in that mode, and
  otherwise reads only what the bot says about them.
- `GET /v1/bots/:id/subscriptions` and a list in bot settings wait for
  slice B.

## 9. Slices

- **A. Session subscriptions**, built: the table, the listener and the
  wake command, the `session` event and its line in the chat, the
  `subscription` turn origin, `start_session`'s `watch`, `watch_session`,
  `unwatch_session` and `list_watches`.
- **B. Visibility in the console**: the subscriptions list on the bot's
  settings, with Unwatch.
- **C. More kinds**: automation runs, then pull requests (§7). Pull
  requests were built first, 2026-11-03 (§7.1), then projects and
  milestones, 2026-11-14 (§7.2).

## Decided

- 2026-10-22 (issue #445): **a bot's delegated session is followed by a
  subscription**, not by a routine with a `session_ended` trigger. It
  changes `bot-routines.md`'s 2026-10-16 decision ("a trigger source, not a `bot_watch`
  table") for a bot following its own work; the trigger stays for
  automations. What `bot-routines.md` wanted holds: the wake is a queued turn and the
  turn queue is the only wake path.
- 2026-10-22: **the event is thin**: the wake re-reads the session as the
  owner, so a late or reordered event wakes for the state that holds now,
  and only once per task and state.
- 2026-10-22: **watching does not ask**, `start_session` subscribes by
  default, and a subscription stops after 20 wakes.
- 2026-10-29: **a task the bot hands off gets one silent stall check**, five
  minutes later, that wakes it only when the task never started or its agent
  was never seen working (§4.1). It changes §2's "`queued` and `in_progress`
  never wake" for that one case; there is still no progress update.
- 2026-11-10: **a bot looks at the work it handed off every few minutes**
  (§4.2): the stall check is the first of six checks, each a quiet wake
  while the task runs. It changes the 2026-10-29 "there is still no
  progress update" and §2's "`in_progress` never wakes" for a task the bot
  handed off; the person still hears only when something is off.
- 2026-11-23: **a look at a running task says where it stands**, in one
  line, when it moved since the last line, rather than `nothing_to_report`
  (§4.2). Oppie started a release
  session, said it would check before calling it done, and each look was
  only "Checked on session"; the owner had to ask "Have you finished?" while
  the release still ran. It changes 2026-11-10's "the person still hears only
  when something is off": a person who hands work off hears how it is going
  whenever it moved, up to six in the task's first hour, and `notify` stays for
  what is off.
- 2026-11-23: **a bot checks back on anything it delegated or waits on**
  with `check_back` (§7.3): a look at a time it names, or on a backoff from
  5 minutes to every 2 hours, for 24 hours from the first. It changes
  §4.2's "Promises" ("nothing else brings a bot back but the hourly
  heartbeat"): a bot that says it will come back to anything now sets the
  look that brings it back.
- 2026-11-29 (#1150): **a promise is a kept follow-up** (§7.4): `check_back`
  stores one row per condition, whose checks go on by themselves from the
  existing queue, report a structured outcome (unchanged, changed, done with
  evidence, unverified), stay quiet unless the person's rule says they hear
  it, confirm a success once, and can be read and cancelled. It changes
  §7.3's "there is no table" and "a chain needs a call in each look to go
  on".
- 2026-11-03: **a bot follows a pull request** (§7.1). The wake is the
  GitHub event's metadata, not a re-read as the owner: it changes §1's
  "the event is thin, the read is fresh" for this kind, because the pull
  request is GitHub's. The event comes from the inbound-events hub, not the
  pull-requests module §7 named, and a close without a merge does not end
  the subscription yet.
