# Bot routines: how a bot wakes on its own

**Decided 2026-10-16, in review; built in the slices of §8. Built so
far: slices A, B, the tab of C and part of D**: the run-target port, bot routines in
the API (a bot saves and runs its routines from chat), the Routines tab, a
heartbeat a bot is given once it has a job, quiet turns, and the spend
guard. `bots.md`
builds a bot that only works when you write to it. This note is how it
works when you do not: on a schedule (its heartbeat), on an event, or
when a session ends. The 2026-10-13 export already draws it:
`BotSettings.dc.html` has a **Routines** tab whose rows are a name, a
*when*, a prompt and an on/off switch, with three kinds of *when*:
a schedule ("Weekdays at 09:00"), a GitHub event ("When a PR is opened in
atlas") and a session ("When a session linked to a task ends").

The research is `../../research/lessons-from-grok-bot.md` §7 (Grok Bot
0.71.2's routines, read from the shipped client on 2026-10-16) and
OpenClaw's heartbeat (`../../research/lessons-from-synara-and-openclaw.md`). Ideas are
taken, no code.

## 1. The shape

A bot never wakes itself. **A routine is an automation whose run target
is a bot**, and its run is a **turn** of that bot, queued like a message
of yours and opened by an `event` message, exactly as an approval
decision opens one today (`bot-approval.policy.ts`, `decisionTurn`).
There is one seam and one path:

```
 schedule tick ──┐                                              ┌─ SessionRunTarget   a session on a host (slice A)
 GitHub event  ──┼─► automations: match → firing → guards ──────┤   AutomationRunTarget port
 session ended ──┤   (one trigger catalog, one runs list)       └─ BotRoutineTarget   a queued turn of the bot
 Run now ────────┘                                                        │
                                                                          ▼
                                                     bot_turn (origin 'routine', sourceKey) → bot-turns worker
```

- **No second scheduler.** `../automations/automations-architecture.md` already has the schedule tick, IANA
  zones, DST rules, missed-slot grace, the inbound-events hub, the guard
  chain, revisions, rate limits and the runs list; a routine reuses all
  of it and differs only in what a run *is*.
- **No second queue.** The bot's turns are already a durable FIFO with
  busy handling (`bot-turn.repository.ts`: `enqueueWithin`, `stageNext`):
  a turn waits as `queued` while another runs, and the end of one stages
  the next. A routine's run is one more queued turn, so durability,
  restarts and "the bot is busy" need nothing new.
- **One event-to-wake path.** "When a session ends" is a trigger source
  of automations (§5), not a watch table beside them.

## 2. Patterns, and why each

| Pattern | Where | Why |
|---|---|---|
| **Port and adapters** (hexagon) | `AutomationRunTargetPort`, with `SessionRunTarget` and `BotRoutineTarget` | Automations never imports bots-chat. A third target later (a Slack reply, a webhook call) is an adapter, not a branch in the dispatcher |
| **Registry by contribution** | `AutomationsModule.contributeRunTargets([...])`, the shape of `InboundEventsModule.contributeSources` | The module that owns a target registers it; the registry refuses a duplicate at boot and fails loudly on a kind nobody contributed |
| **The target owns its whole run** | `decide` → `launch` → a `RunDispatchRef` the run records | The handler records a ref without reading its kind, so a new target changes the ref's union and the run's persistence, never the dispatcher |
| **Idempotent enqueue** | `bot_turn."sourceKey"`, unique per bot | A run the queue dispatches twice finds the turn it already queued, the same key `../automations/automations-architecture.md` §3 writes down for every hop (`automation-run:<runId>`) |
| **Guards as pure policies** | `../automations/automations-architecture.md`'s guard chain, plus what `BotRoutineTarget.decide` adds | Same contract (`allow`, `skip(reason)`, `defer(until)`); each is a function with a table test |
| **Domain events, not reads across modules** | automations subscribes to `SessionTurnChangedDomainEvent` | Sessions raises it for "a consumer that owns a turn's reason"; nothing subscribes yet, and this is the first |

## 3. The run-target port (automations)

```ts
// automations/application/runs/automation-run-target.port.ts
export interface AutomationRunTargetPort<TInput = unknown> {
  readonly kind: AutomationRunTargetKind;
  /** Its own guards, then what to launch. */
  decide(context: RunTargetContext): Promise<RunTargetDecision<TInput>>;
  /** Carry the run out as the owner; idempotent on the run's id. */
  launch(context: RunTargetContext, input: TInput): Promise<RunDispatchRef>;
  /** What a refusal thrown by `launch` means for the run; null for a fault. */
  refusalOf(error: unknown): RunRefusal | null;
}

// automations/domain/automation.types.ts — what a run records
export type RunDispatchRef = { kind: 'session'; sessionId: string } | { kind: 'bot_turn'; turnId: string };
```

- `RunDispatchResolver` runs the guards every run shares (deleted,
  paused, stale, the owner's scope), then the target's. What it hands the
  handler is a launch already bound to its target and input, so no
  `unknown` reaches the handler.
- The handler records `run.dispatched(ref, revisionId, at)` without
  reading the ref's kind, and maps a refusal through the target.
- The host's capacity, disk and slot claim live in `SessionRunTarget`,
  since only a session holds a place on a host.

### What an automation records

| Change | Why |
|---|---|
| `automation."runTarget"` (`session` \| `bot`, not null, default `session`) | The dispatcher picks the adapter from it; it never changes over an automation's life, so it is on the automation, not the revision |
| `automation."botId"` (nullable, FK to `bot` `ON DELETE CASCADE`), `CHECK (("runTarget" = 'bot') = ("botId" IS NOT NULL))` | "The routines of this bot" is the Routines tab's one read: index `("organizationId", "botId") WHERE "botId" IS NOT NULL`. A bot's routines go with it |
| `automation."projectId"` nullable, `CHECK ("runTarget" = 'bot' OR "projectId" IS NOT NULL)` | A bot's heartbeat belongs to no project, and must not be deleted with an unrelated one. A session automation still needs its project |
| `automation_revision` session fields (host, agent, model, permission, repositories) nullable, with a `CHECK` per target | A bot routine's revision is its prompt; it runs on the bot's provider, model and effort **as they are at the run**, like an approval's turn |
| `automation."credentialScopes"` jsonb, nullable | The scopes of the credential that saved it (§6); null for a browser session |
| `automation_run."botTurnId"` (nullable, FK `ON DELETE SET NULL`), beside `"sessionId"`, `CHECK (num_nonnulls("sessionId", "botTurnId") <= 1)` | The runs list links either; no execution field is copied (`../automations/automations-architecture.md` §Q4) |

## 4. The bot target (bots-chat)

`BotRoutineTarget`, contributed by bots-chat:

- **`decide`**: the bot is still there and its provider usable (a key, or
  a signed-in ChatGPT). A missing provider skips and pauses the routine
  (`bot_provider_missing`), so it does not fail every hour. Then it
  renders the opening message (below).
- **`launch`**: queues a turn through the same `enqueueWithin` a message
  uses, with `origin = 'routine'` and `sourceKey = automation-run:<runId>`,
  on the bot's provider, model and effort as they are now, as the owner,
  with the routine's credential scopes. A duplicate `sourceKey` returns
  the turn already queued. It answers `{ kind: 'bot_turn', turnId }`: the
  turn exists from this moment, queued or running, so the run always has
  its execution to point at.
- **Busy, overlap and repeats**: a routine whose last run's turn is still
  queued or running is *live*, so `../automations/automations-architecture.md`'s overlap guard (`skip` by
  default) is what stops a bot that was busy for an hour from running the
  same routine four times. No coalescing of its own.
- **Order**: turns run in the order they were queued, messages and
  routines alike, as today.

### The opening message

`BotMessageEvent` grows from `{ kind: 'approval' }` into a union with
the one routine-activity shape of "In the chat" below; a run's opening is
its `ran` activity. Until 2026-11-10 the chat drew it as one event line
("Routine · Morning PR digest"); it draws nothing for it now ("In the
chat"), and the opening tells the bot so and to write as itself dropping
by. Its words for the
bot are the routine's prompt, then, for an event trigger, the event inside
`<untrusted_external_data>` with `../automations/automations-architecture.md` §Q15's preamble: one pure
function in bots-chat's domain, `routineOpening`, beside `decisionTurn`.

`bot_turn."origin"` (`message` \| `approval` \| `routine`, default
`message`) says why a turn exists, so the chat and the runs list can tell
them apart without reading messages.

### The bot's routine tool

As in Grok Bot, a bot has **one** routine tool, `update_routine`, over
**its own** routines only (`automation."botId"` is the bot), and chat is
where routines are made and changed:

| Action | Input |
|---|---|
| `create` | `name`, `prompt`, `triggers` (one, or several that any one fires), `enabled` |
| `update` | `routineId` and what changes |
| `pause`, `resume`, `run_now`, `delete` | `routineId` |
| `list` | — (name, *when*, enabled, last and next run) |

Which calls ask is **one rule**, not a table: a pure policy beside the
tool, `routineCallAsks(action)`, answers *does the owner have to consent
to this?* A call runs without a card only when it **spends nothing and
can be undone**: `list` and `pause`. Everything else asks, `run_now`
included, because a bot's run is spend nobody clicked for (an unattended
routine turn could otherwise start another routine). Saving shows "Allow
{bot} to save a routine?" with the name, the *when* and the prompt. A new
action (rotating a webhook key, turning a template on) answers the same
question and needs no new row. The owner acting on the Routines tab
(§7) is the consent itself, so the tab never asks. So is the person's own
`/schedule <request>` (`bots.md` §4.1, since 2026-11-03): in that turn a `create`
runs without a card (`routineCallAsks(action, ranSchedule)`); everything
else in it still asks.

Every write answers the bot's whole list again, so it never acts on a
stale picture. It replaces `bots.md` §4.5's `create_automation` family for a
bot's own routines; a bot still reads the workspace's other automations
with `list_automations`.

### In the chat

Routine activity in the chat is **one shape**: an event of kind
`routine` with `activity` (`saved` \| `changed` \| `paused` \|
`resumed` \| `deleted` \| `ran` \| `failed`), the routine's id and
name, the run when there is one, and a `reason` in words for `paused` and
`failed`. The bot reads them all in its history. **The chat shows only
the ones that need the owner** (2026-11-10; until then every one was an
event line, and the owner read a bot's chat as an automation's log):

- `saved` to `deleted` have no line: the bot says in its own words what
  it saved or changed, and a change on the tab is the owner's own. A
  pause the owner did not make is the exception, below. The export keeps
  them all ("Created routine *Morning PR digest*").
- `ran` opens the routine's turn and has no line either, nor the
  routine's name anywhere in the chat: the turn reads as the bot writing
  to you. Its opening (`routineOpening`) tells the bot that the person
  sees only what it writes, so it comes back the way a colleague would
  ("Hey, I'm back for my half-hour look at the pull requests") and never
  writes a run report. The same voice is a rule of every turn (the
  prompt's "How a turn goes").
  The opening also says what to do with a blocker the last run ended on
  (2026-11-12, `repeatedBlockerAsk`): not answer with it again, but check
  whether it still holds and solve it in this run by another way to what
  the routine is for (a closed session is replaced by a new one with the
  same task); only when no way round makes sense is the person told, once,
  and later runs are told to call `nothing_to_report` and write nothing. A
  loop's run is told the same, and ends the loop instead. The eval shows
  the bot still writes the blocker beside the call (open, 2026-11-12).
  While the chat hides its tool calls (the wrench in its bar, off by
  default), a run that completed having only run tools, with no reply,
  session or draft to show, is left out altogether, so an hourly
  heartbeat leaves no gap; the wrench shows it again. A run that replied,
  failed or was stopped stays, and one that failed before the bot wrote
  keeps its place, with why.
- `failed` is drawn as a notice, "Routine *Morning PR digest* did not
  run" with the reason, and **Open routines**: a run that expired, or one
  skipped by a run limit, a missed slot or an agent that cannot start. A
  skip the owner asked for (paused, deleted, still busy, our own event)
  is not a failure. A run that could not start because the bot's
  provider has no credential is told by its `paused` line instead
  (`bot_provider_missing`), which is drawn as the same notice with its
  reason; a pause the owner made has no line. A turn of a routine
  that ended `failed` says so in its own turn, as any turn does.
- **Lines outside a turn.** A routine changed on the tab, paused by the
  dispatcher or failed before its turn existed happened in no turn, so
  `bot_message."turnId"` is null for it, and only for an event. The chat
  places it by when it happened; the bot reads it in its history like
  any event. Each line's id is the domain event's, so an outbox
  redelivery writes it once. Since 2026-11-04 the runs a rate limit
  refuses are the exception: every run of a routine one cap refuses in
  the same clock hour shares one line, keyed by the routine, the reason
  and the hour, so a burst of events past the cap is said once, not once
  a run (it was dozens of identical lines when a Gmail routine was handed
  a backlog of old mail).

**One writer.** The tool and the tab both change a routine through the
same automations commands (`SaveBotRoutine`, `RunAutomation`,
`DeleteAutomation`), and neither writes a line: the automation raises a
domain event for each change and its runs raise theirs, and one listener
in bots-chat turns an event of a bot's automation into its activity
line. A new way to change a routine writes its line without knowing the
chat exists.

## 5. When a session ends

"When a session linked to a task ends" is a trigger of automations, as
the export draws it: source `session`, event `session_ended`, with a
filter on what the catalog allows (`linkedToTask`, `startedBy`). An event
handler in automations on `SessionTurnChangedDomainEvent` (to an ended
state) matches it like any other event and fires a run, with the cause
key `session-turn:<sessionId>:<seq>`. A bot that wants to hear about the
sessions it starts holds a routine with `startedBy = itself`; there is no
watch table and no second consumer of the event.

**Changed 2026-10-22** (issue #445, `bot-subscriptions.md`): a bot that wants to hear
back from a session it delegated holds a **subscription** to it, not a
routine: one delegation, ended with the work, waking on input needed too.
The trigger above stays for automations; its wake is still a queued turn.

## 6. The heartbeat, and trust

**A heartbeat is a routine** on a schedule whose prompt is "check in":
read your instructions, the plan, your open sessions, and act or stay
quiet. The bot creates one with `update_routine` (it asks, §4) when asked in
chat. `INSTRUCTIONS.md` already holds the bot's
job, so there is no separate heartbeat file.

**Changed 2026-11-06:** a bot is **given its heartbeat once it has a
job**, as OpenClaw's agents always have one. When its `INSTRUCTIONS.md`
goes from empty to written (at its creation, from Settings, or by the bot
setting itself up in its first chat), the document raises
`BotJobSetDomainEvent` on the outbox with the write, and a listener in
bots-chat saves a routine named **Heartbeat**: hourly, at a minute past the
hour spread by the bot's id (`heartbeatMinute`, so a workspace's bots do
not all wake at :00), on, as the bot's owner and within the scopes of the
credential that wrote the job. Its prompt (`bot-heartbeat.policy.ts`) is
the check-in above: reread the instructions and the plan, look at the
sessions, pull requests and mail the bot looks after, act on what needs it,
`notify` what the person must know, and otherwise call `nothing_to_report`.
A bot with no job gets none: it would only wake to its Getting started
prompt and greet nobody, at a model turn an hour. A redelivered event finds
the routine by its name and saves no second one; a bot or owner that is
gone gets none; a revert gives none, and a later edit of the job adds none.
It is an ordinary routine: the owner pauses, edits or deletes it on the
Routines tab or in chat. Event wakes (a watched pull request, new mail, a
followed session) are unchanged and still wake the bot at once; the
heartbeat is what makes it act between them. Bots that already had a job
before this get no heartbeat until asked.

**Changed 2026-11-15** (asked by the owner: "the heartbeat is eating my
tokens", then "better it only wakes up two times a day, and can be
customized"). An hourly model turn on every bot with a job, around the
clock, spent tokens to say `nothing_to_report`. So:

- **No heartbeat by default.** The listener on `BotJobSetDomainEvent` is
  gone, and so is the event, which nothing else read. A bot gets a
  heartbeat only when its owner asks it for one in chat.
- **Twice a day.** Migration `PauseDefaultBotHeartbeats` moved every
  heartbeat still on its one hourly trigger to two daily triggers, 09:00 and
  18:00, in the zone its owner last wrote to the bot from (their own
  message, never another bot's ask; UTC when they never wrote with one),
  and paused every running one with `pausedReason = 'user'`. The owner
  turns it back on from the Routines tab and changes its times there or in
  chat, like any routine; a heartbeat whose triggers the owner had changed
  kept them. Its times are its waking hours: there is no rule on top.
- **Idle beats are skipped.** A scheduled beat runs on its first beat and
  when the bot had a turn since the last one that was neither a routine's
  nor a loop's (a message, an approval, an answer, another bot's ask, a
  wake, a goal); otherwise the run is skipped as `idle`, before any model
  turn, and silently (it is not a failure; the routine's runs show it).
  Another schedule does not count, or two would keep each other awake. The
  owner's Run now, and a run an event trigger the owner added fired, always
  run. The rule is `routineIsIdle` (`bot-heartbeat.policy.ts`), which
  recognises the heartbeat by its name; `BotRoutineTarget` asks it for
  every routine run and only returns its answer. Which origins are not news
  is one list there, `HEARTBEAT_QUIET_ORIGINS`, that the query reads.

- **Quiet turns.** A routine turn with nothing to say calls
  `nothing_to_report` instead of writing a message; the chat draws one
  collapsed activity line. **Built 2026-11-06**: the tool is offered on
  every turn nobody is waiting on (a routine, a wake, a goal, a loop) and
  never on a message, an approval or a question, and a routine's opening
  tells the bot to use it. A quiet turn writes no assistant message, which
  is how the spend guard below tells it from a report. **Kept in code since
  2026-11-13**: a model told to write nothing still wrote (a routine's
  blocker, said again around the call on every run), so a turn that ends on
  `nothing_to_report` keeps no message. What it writes after the call is
  neither streamed nor stored, and what it stored before is taken back when
  the turn ends; the sidebar's line goes back to the last words that
  remain. Another call after it, or a message the person steers in, lifts
  the silence. OpenClaw does this with a `HEARTBEAT_OK`
  reply; a tool is explicit and cannot be confused with prose. Bots only:
  a person's session automation has a run page, not a chat.
- **Spread, not on the minute.** A schedule trigger's config gains an
  optional `spread` (minutes). The fire time is
  `slot + hash(triggerId, slot) mod spread`: deterministic, so every
  replica and every recomputation of `nextFireAt` agrees, and a
  workspace's routines do not all fire at 09:00:00. The console says
  "Every day around 09:00". A pure function in `trigger-config.policy.ts`,
  with a table test across DST changes.
- **The spend guard**, as Grok Bot does it. Routines that keep running
  while nobody reads what they say are money for nothing. *Unread* is the
  bot's routine turns that ended with something to say (quiet turns do
  not count) since the owner last opened the bot's chat
  (`bot."ownerReadAt"`). One pure policy, `routineSpendGuard`, answers
  `allow`, `nudge` or `pause`:

  | When | What happens |
  |---|---|
  | 3 unread and the chat unopened for 24 h | **Nudge**, once: a Needs input card, "You've been away for a bit. Keep my routines running?", with *Keep them running*, *Pause them all*, *Keep running, don't ask again*. The run goes ahead |
  | 10 unread, or the chat unopened for 72 h with any unread | **Pause**: every routine of the bot pauses with `pausedReason = 'unattended'`, the notice "Routines paused while you were away", and a card with *Resume routines* and *Keep them paused* |

  *Don't ask again* turns the guard off for that bot
  (`bot."routineSpendGuard" = false`). The numbers are `AutomationPolicy`
  settings at `../automations/automations-architecture.md`'s three levels. Grok Bot's own thresholds are not
  in its client, so these are ours. The shared run budget and the overlap
  guard still hold too.

  `BotRoutineTarget.decide` asks the policy and decides **this run
  only**: `pause` skips it with reason `unattended`. Pausing the bot's
  whole set is a bot-level step of its own, `PauseUnattendedRoutines`
  (bots-chat), raised by a listener on that skip and idempotent, so two
  runs skipping at once pause the set once and no routine's run owns the
  others.

  **Changed 2026-11-07, built** (asked by the owner: "the same way that
  Claude, when it starts watching, stops after some time"). The guard
  behaves like an agent watching a pull request for someone who stopped
  looking: it stops on its own, says so once, and comes back as soon as the
  person is back. So there is no nudge and no card:

  | When | What happens |
  |---|---|
  | 3 routine reports the owner has not seen (quiet turns do not count), or 72 h since the owner was last in the bot's chat, whatever the routines said | **Pause**: the run is skipped as `unattended`, every live routine of the bot pauses with `pausedReason = 'unattended'`, and one Inbox line says "I paused my routines while you were away. They start again when you open this chat." |
  | The owner is back: opens the bot's chat (or brings its tab back into view), writes to it, or decides one of its cards | **Resume**: every routine paused as `unattended`, and only those, starts again; the chat's lines say so |

  - Presence is `bot."ownerSeenAt"` (not `ownerReadAt`), written by
    `POST /bots/:id/seen` and by sending a message, deciding an approval,
    or answering or dismissing a question; every visit is stored, never
    backwards, so a late pause can tell the owner came back. The console's
    chat sends it when it opens, when its tab comes back into view, and at
    most once a minute while the owner is active in it (a key, the pointer,
    a scroll, focus). A tab merely left open is not a reader: a chat in
    view with nobody at it stops like any other. A new bot is seen at its
    creation.
  - The 72 h rule stops a heartbeat that only ever stays quiet: quiet
    beats still cost a model turn each.
  - The owner's own Run now passes the guard.
  - A routine the owner paused, or one paused for a missing key, keeps its
    reason: coming back does not resume it.
  - The pause of the rest is `PauseUnattendedRoutines` in automations,
    raised by a bots-chat listener on the first routine's pause. It answers
    the oldest routine paused as `unattended`, and only that routine's
    pause puts the Inbox line, so the owner hears it once however many
    routines stopped. The line is in the owner's saved language
    (`bots.routineGuard.notice`). A pause delivered after the owner was
    back in the chat stops nothing more (`ownerBackSince`).
  - The numbers are the workspace's automation settings
    (`unattendedReports`, `unattendedAwaySeconds` on
    `PATCH /automation-settings`), the platform's 3 and 72 h by default,
    with no ceiling: they only stop routines sooner or later.
  - **Pause while you're away**, a switch on the bot's Routines tab
    (`bot."routineSpendGuard"`, on by default), turns the guard off for a
    bot that should run unattended; turning it off resumes what it had
    paused, and a pause delivered after it was turned off stops nothing
    more. A run the guard was already skipping as the switch flipped may
    leave its own routine paused; the owner's next visit to the chat
    resumes it.

  **Removed 2026-11-10** (asked by the owner: "I do not want to have my
  routines stopped … it is causing more problems than nothing"). A routine
  that reports every half hour ("no new Sentry events") paused after an hour
  and a half without opening the chat, so the guard stopped exactly the
  watches the owner set up to run without them. OpenClaw, whose heartbeat
  this note follows, has no such guard: it saves cost with active hours, a
  `HEARTBEAT_OK` reply that is dropped, and skipping a heartbeat with nothing
  to do. So routines run on their schedule until the owner pauses them, and
  what bounds their cost is the run budget, the overlap guard and quiet
  turns. What was removed is migration `RemoveRoutineSpendGuard` and the
  decision log below. If cost needs a bound again, active hours per routine
  is the shape to reach for first.
- A routine **runs as its owner** (`../automations/automations-architecture.md` §Q5), re-checked at dispatch,
  with the bot's permissions as they are at the run; a routine never
  widens them. A routine created **by the bot** goes through
  `update_routine`, which asks, and Approve is the consent. A routine
  from a template starts paused, and the bot asks once whether to turn
  them on.
- A routine fired by people outside the workspace (an issue opened by
  anyone) keeps the bot's *ask* tools asking: an unattended turn cannot
  approve its own card. Since 2026-11-27 a GitHub event fires a routine only
  when an insider of the repository caused it
  ([`../automations/automations-architecture.md`](../automations/automations-architecture.md),
  "Insiders only"): a
  stranger's issue or comment on a public repository starts no run.

## 7. The Routines tab

Bot settings gain **Routines**. As in Grok Bot, the chat is where a
routine is made and where its triggers change; the tab is controls, plus
a hand edit of the routine's name and prompt (changed 2026-11-21, below).

- **A row** is the name, the *when* in words ("Weekdays around 09:00",
  "When a PR opens in atlas") or "Paused", and a switch ("Pause *name*,
  *when*"). Its menu: Pause or Resume, **Run now** ("Running…" while its
  run is live), **Edit**, **Delete**.
- **Edit** opens a dialog with the routine's name and prompt to change by
  hand, and its *when* read-only with **Ask in chat**, which puts "Edit your
  routine: *name*" in the chat's composer so the bot changes the triggers
  through `update_routine` and its card. **Changed 2026-11-21:** Edit only
  sent you to the chat; the owner wanted to fix a prompt without asking the
  bot to rewrite it, so `PATCH /bots/:id/routines/:routineId` takes `name`
  and `prompt` beside `enabled`, the prompt saved as the routine's next
  revision with the editing credential's scopes, as `update_routine` does.
- **Delete** confirms: "This deletes the routine and stops its future
  runs. This can't be undone."
- **Changed 2026-12-19: the tab reads a page at a time.** `GET
  /v1/bots/:id/routines` answers `{ data, meta: { total, page, limit,
  totalPages } }`, 25 oldest first unless asked, up to 100; **Load more
  routines** under the cards reads the next, a page that fails saying so
  with Try again. With `order=next` it lists only the routines with a run
  coming or paused, the soonest first and the paused ones after, which is
  what the chat's activity panel reads (its two, and "*n* more" from the
  total) instead of sorting and cutting the whole list in the browser. The
  bot's own chat tools still read every routine it has.
- **Opening a row** shows its instruction (the prompt, as Markdown), *when
  to run* (one line per trigger, with its mark), and its last runs.
- **Empty**: "Routines are tasks this bot runs on a schedule or when
  something happens. Ask it in chat to set one up."
- **Why it was quiet** (2026-11-29, issue #1144). Under the card's last and
  next run, apart from each other:
  - **The account it watches.** One line per Gmail account a trigger waits
    on: checked at what time, *not checked yet*, *disconnected* (reconnect in
    Settings → Mail), *could not be read since …* (Gmail's limit, or Gmail
    unreachable), or *Gmail dropped its history at …, so mail from before then
    was not checked*; an account no longer connected says so. It is
    aggregated health, not a log: the minute's poll, which already reads each
    watched account, writes one `gmail_watch_check` row per account (last good
    read, last failure and why, last history reset), and nothing per message.
    A first read, or one after a pause, starts from now on purpose and is not
    a reset. GitHub and webhook triggers show no line yet: a webhook already
    says when it last received, and GitHub's health is the App's.
  - **Its recent runs**, newest first, up to six, skips included: a skip
    says why (paused, a rate limit, still busy…); a completed run says how
    its turn ended for the owner, `quiet` (it wrote nothing: `nothing_to_report`
    or only tools) or `replied` (it wrote in the chat); and beside it, as its
    own outcome, whether its Inbox notice (`notify`) was `sent` or `failed`, a
    refused notice never drawn as delivered. The report is derived on read
    from what the turn kept (whether it left words, each call's name and
    error flag), never from the words or the notice's text, and needs no new
    column, no extra scheduler or heartbeat and no model turn. A duplicate
    delivery is still one run (the cause key) and so one line.

The switch, Run now, Edit's Save and Delete are the owner acting, so
there is no card. They dispatch the same commands `update_routine` does, so their
activity lines come from the same listener (§4, "In the chat").
`/automations` lists bot routines too, with the bot that runs them, on a
tab of their own (`/automations/routines`) between Automations and Runs.

## 8. Slices

Each is a stacked pull request, green on `pnpm ci:local`.

- **A. The run-target port** — built. `AutomationRunTargetPort`, the
  registry, `SessionRunTarget` holding today's dispatch, the run recording
  a `RunDispatchRef`; no behaviour change.
- **B. Bot routines in the API** — built. The automation columns of §3,
  `bot_turn."origin"` and `"sourceKey"`, `BotRoutineTarget`, the routine
  opening message (its `ran` activity; its "Routine · *name*" line was removed on 2026-11-10), and
  `update_routine` with its consent policy. The console's session lists
  leave routines out until C draws them.
- **C. The Routines tab** of §7, in two pull requests. The first is the
  tab: `GET`, `PATCH`, `POST …/run` and `DELETE` under
  `/bots/:id/routines`, dispatching the commands `update_routine` does, and
  a `RoutineCard` per routine (switch, Run now, Edit in chat, Delete). The
  second: bot routines on `/automations`, the activity listener with the
  other activities and the failure notice, and the `bot_provider_missing`
  pause (until then a routine whose bot has no usable provider is skipped,
  not paused).
- **D. Heartbeat comfort.** `nothing_to_report`, `spread`, and the spend
  guard with its two cards. **Built 2026-11-06:** `nothing_to_report` and a
  heartbeat by default once a bot has a job, spread by the bot's id rather than by a
  trigger's `spread` setting. **Built 2026-11-07:** the spend guard,
  without its cards (§6, "Changed 2026-11-07"); **removed 2026-11-10** (§6).
  The general `spread` is still to build.
- **E. More triggers.** "When a session ends" (§5), then a webhook with a
  key per routine (`POST /automations/webhook/{id}`, `Authorization:
  Bearer`), as Grok Bot offers. **The webhook was built 2026-11-20 in
  another shape** (see Decided, 2026-11-20): an unguessable token in the
  URL, `POST /api/v1/routine-webhooks/{token}`, optionally signed.

## Decided

- 2026-10-16, in review of the first draft: **a routine's run is a queued
  turn**, not a row in a wake ledger drained when a turn ends: the turn
  queue is already durable and handles a busy bot. Repeats are the
  overlap guard's; there is no coalescing and no priority for messages.
- 2026-10-16: **"when a session ends" is a trigger source of
  automations**, not a `bot_watch` table with its own event handler.
- 2026-10-16: **the open questions, decided.** A routine keeps the scopes
  of the credential that saved it; bot routines share the workspace's run
  budget; they are listed on the bot's Routines tab and on `/automations`;
  the quiet-turn tool is `nothing_to_report`, for bots only.
- 2026-10-16: **a bot routine has no project**: `projectId` is required
  only of session automations.
- 2026-10-18: **routines mimic Grok Bot's behaviour** (research §7 and
  its second read): one `update_routine` tool for a bot's own routines,
  where one consent policy decides which calls ask; a Routines tab of
  controls where Edit hands the change to chat; one routine-activity
  event for changes, runs and failures, written by one listener whatever
  path made the change; webhook triggers later. It replaces `bots.md` §4.5's
  `create_automation` family for a bot's own routines.
- 2026-10-18: **the spend guard is back**, as Grok Bot has it: a nudge,
  then a pause of every routine of the bot, measured on unread routine
  results and the time since the owner opened the chat, with *don't ask
  again*. It replaces 2026-10-16's "no spend guard yet" (recorded in
  `product/README.md`), and stays a pure policy as that review asked; the
  pause of the whole set is a bot-level step, not part of one run's
  decision.
- 2026-10-18, building slice C's second half: **routine activity is a
  line outside any turn**, keyed by its domain event (`bot_message."turnId"`
  nullable for events only). The `failed` notice covers runs that expired
  or were skipped by a limit, a missed slot or an unavailable agent; a
  missing provider pauses (`bot_provider_missing`) and its `paused` line is
  the notice; a failed routine turn is shown by the turn itself. The
  "Routines in this change" group waits until a line knows its turn.
  `/automations` lists bot routines in their own table under the
  automations, each opening its bot's Routines tab
  (`GET /automations/routines`). On 2026-11-11 the owner asked for the
  two in tabs: the table moved to a Bot routines tab,
  `/automations/routines`, which says where routines are made when there
  are none.
- 2026-10-16, in review of slice A: **the run records a `RunDispatchRef`**,
  a union over targets, and the dispatcher hands the handler a launch
  bound to its target, so a new target does not touch the handler.
- 2026-11-06, asked by the owner: **a heartbeat by default.** A bot gets
  an hourly Heartbeat routine as soon as it has a job (§6), so it is
  proactive without being asked, as OpenClaw's are; its spread is a minute
  derived from the bot's id. Not at its birth: a bot with empty
  instructions would wake to its Getting started prompt every hour. Until the spend guard is built, what bounds
  its cost is the run budget, the overlap guard and quiet turns.
- 2026-11-07, asked by the owner: **the spend guard stops and comes back on
  its own**, like an agent that stops watching a pull request when nobody
  writes, says so once, and resumes when written to. No nudge and no cards:
  a pause after 3 unseen reports or 72 h away (the workspace's settings),
  one Inbox line, a resume as soon as the owner is back in the chat, and a
  per-bot switch to turn it off (§6).
- 2026-11-10, asked by the owner: **no spend guard.** It paused a
  half-hourly Sentry triage within hours of the owner looking away, which is
  the opposite of what a routine is for; OpenClaw has none. Routines run
  until paused; the run budget, the overlap guard and quiet turns bound the
  cost (§6, "Removed 2026-11-10").
- 2026-11-15, asked by the owner: **no heartbeat by default, and twice a
  day.** Existing ones moved to 09:00 and 18:00 in the owner's zone and
  paused; a beat with nothing new in the chat since the last one spends no
  model turn (§6, "Changed 2026-11-15").
- 2026-11-20, building slice E's webhook (#953): **the URL is the
  credential, and it is the routine's.** `POST /api/v1/routine-webhooks/{token}`
  with an unguessable token in the path, not `Authorization: Bearer` on the
  routine's id: the senders it is for (Sentry, a deploy pipeline, a form, a
  home-automation hub) are often given a URL and nothing else. One URL per
  routine, kept in `automation_webhook` beside the routine rather than on its
  trigger, because an edit rewrites the triggers with new ids; triggers saved
  without a webhook take the URL with them. Only the token's SHA-256 is kept,
  so the URL is shown once. An optional signing secret, sealed under
  `BOTS_PROVIDER_KEY`, makes the URL take only `x-oppenheimer-signature:
  t=…,v1=…` (HMAC-SHA256 of `<t>.<body>`, Stripe's scheme), within five
  minutes. The bot writes the trigger in chat with `update_routine` but never
  sees the URL or the secret: the person issues, replaces and revokes them on
  the Routines tab. The body (the first 16 KiB of up to 256 KiB) is stored on
  the run (`automation_run."webhookPayload"`), not in the inbound-events hub,
  so the endpoint answers `202` with the run's id at once; it reaches the bot
  in the untrusted-data envelope, as GitHub and mail text do. The guards are
  the event triggers': paused is refused (`409`), the hourly caps record a
  skip, a run in progress and a provider with no key are the dispatcher's.
  `Idempotency-Key` makes a retried POST the same run. Session automations
  do not get it yet: their editor would need its own URL screen.
- 2026-11-27, security review I: **signed unless asked otherwise, and a
  signature counts once.** A URL issued through the API without `signed` is
  signed whenever `BOTS_PROVIDER_KEY` is set (unsigned, and said so in the
  answer, where it is not); URLs already issued keep what they were issued
  with, since signing is the stored sealed secret, not a column default. The
  console sends its checkbox's value, still unticked by default; ticking it
  by default is a console change waiting for its screenshots. A valid
  signature is claimed in Redis (`SET NX`, eleven minutes: the window either
  side of now) by the routine, its timestamp and the body's digest, so the
  same signed request posted again is refused `401`, whatever
  `Idempotency-Key` it carries: that header is not signed.
