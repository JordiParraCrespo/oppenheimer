# Quiet wakes: the chat reads like a messenger, the rest goes beside it

**Proposed 2026-11-29. Slices 1 and 3 built 2026-11-30 (§5.1, "As built"); slice 2, the queue, not built.** The owner, after a day of Oppie
following pull requests and sessions, with screenshots of its chat:
"this feels like spaghetti". Three asks:

1. Events should not land in the chat's main thread. It should feel like
   WhatsApp, where everything under the hood stays under the hood.
2. A task the owner is doing with the bot finishes before an event is
   handled, because an event in the middle makes the task slow.
3. What happened goes in a panel at the chat's right, like Synara's
   Environment card: what was received, what woke the bot, what waits.
   This can come second.

This note changes `bot-subscriptions.md` §4 ("The chat draws the opening as
one line"), §4.2, §7.1 and §7.3, and `bots.md` §4.6's queue (`BotQueueLanes`).

## 1. What the screenshots show

- **A quiet wake still leaves a line.** A wake that has nothing new ends
  on `nothing_to_report` and keeps none of the bot's words
  (`bot-routines.md` §6), but its `session`, `pull_request` or `check_back`
  event is drawn: three "Checked on session …" lines in a row, with nothing
  under any of them. Of the events that wake a bot, the quiet chat (tool
  calls hidden, the default) hides only `task` (`TOOL_EVENT_KINDS` in
  `apps/web/src/features/bots/lib/chat-turns.ts`); `compaction` is hidden
  in both views, and a `routine` shows only when it needs the owner.
- **One turn per event.** Three sessions ending are three turns, three
  lines and three openings ("Let me confirm the merge on GitHub."), each
  repeating what is always true ("GitHub shows no checks": CI is local
  here, `AGENTS.md`).
- **An event slows the task in hand.** The lanes already put the owner's
  waiting messages first (`bots.md` §4.6, `BotQueueLanes`), but a bot runs
  one turn at a time (§2), so a message sent while a wake runs waits for it.
  A turn has no time limit (`bots.md` §2, since 2026-11-09), so a wake that
  reads a lot can hold the owner for minutes. A wake also runs in the gap
  between two of the owner's messages, so the owner's next message waits
  behind it.

## 2. What Claude Code and Synara do

**Claude Code** (read 2026-11-29 from its own cloud harness): pull request
comments, CI results, merges, scheduled check-ins and finished background
tasks arrive as turns of their own in the one conversation. By default they
do not interrupt: a message due while a turn runs waits until that turn
ends (`send_later`). `send_message` can ask for `now`, which does
interrupt, `next` or `later`. The app
draws each as a thin divider line in the transcript, which is the line the
bot chat copied. Subagents are for parallel work inside a turn, never where
events go. One context is right, because the agent must remember what it
delegated in order to act on its result. Claude Code is a coding tool, read
by someone watching the work. That is not a messenger.

**Synara** (`Emanuele-web04/synara`, MIT, read at `e4556f3` on 2026-11-29,
`apps/web/src/components/chat/environment/`). Its Environment card:

- A 288px card pinned to the chat column's top right, `floating` over the
  transcript or `docked` with the transcript inset beside it, kept mounted
  so it opens and closes in step with the inset (`SidePanelOverlay`).
- Sections, each a muted label over rows of one shape (icon, label,
  trailing value or caret: `EnvironmentRow`). A section with nothing to say
  renders nothing, not an empty row, and draws its own leading divider only
  when it shows. A gear sets which sections show.
- **A busy section stays one line.** Background tasks read "2 running",
  with the failed ones in red beside them. Clicking opens the full list as
  a tab of the right dock (`EnvironmentBackgroundTasksSection` →
  `BackgroundTasksDockPane`). Subagents work the same way; side chats are
  listed as rows, each opening its chat.
- A Recap section: the latest few lines of where things stand. Pinned
  messages, project instructions and a notepad follow it.

What is taken: the card, its one-line sections that open a full list
beside the chat, sections hidden when empty, and the transcript holding
only the conversation. Ideas are taken, no code.

## 3. The queue: your task first

Three rules where the next turn is picked (`stageNext` and
`enqueueLocked` in `apps/api/src/bots-chat/database/bot-turn.repository.ts`,
the lanes of `bots.md` §4.6); the lanes stay as they are.

- **Hold.** While the owner is in a conversation with the bot, a
  `background` turn is not started. In a conversation means one of three
  things: an `owner` turn is queued or running; one ended less than
  `BOT_OWNER_HOLD_MS` ago (2 minutes); or the owner is typing in the bot's
  composer. Typing is a new signal from the bot's composer: at most one
  every few seconds, and never the words. A held turn waits at most
  `BOT_HOLD_MAX_MS` (10 minutes) from when it was queued, so a long chat
  cannot bury a session waiting for input. The `bots` lane is not held: a
  bot asking another is someone waiting.
- **Yield.** An owner message that arrives while a `background` turn runs
  stops that turn and queues it again. This only happens if every call it
  has made so far is a read: a wake re-reads what woke it
  (`bot-subscriptions.md` §1, "the event is thin, the read is fresh"), so
  running it again later loses nothing. A turn that has made a write, or
  holds an approved call in flight, finishes as it does today. The stopped
  turn is not a new state: it goes back to `queued`, behind the owner's
  turn, and what it had stored is dropped, so it keeps nothing in the chat.
  Its wake was already counted once against the subscription's 20 and is
  not counted again.
- **Fold.** When the hold lifts, the waiting wakes of the bot run as
  **one** turn: those of a subscription, a followed pull request or a
  `check_back` look. The turn opens with each event in the order they came,
  and the bot answers once: one message for everything that moved, nothing
  when nothing did.
  - **Only turns with the same rights fold.** That means the same
    `requestedBy`, credential scopes and conversation, which is what
    `takesSteer` (`bot-steer.policy.ts`) checks before a message joins a
    running turn, and also the same time zone, a new condition. The same
    conversation is required because a turn answers in one conversation,
    and `takesSteer` already refuses to mix them. Today every wake runs in
    the console conversation (a `bot-subscriptions.md` §7.4 promise made on
    Telegram is told in the console), so this starts to matter once a
    follow-up answers on its own channel, that section's later slice. A wake with other
    scopes runs on its own, so a folded turn never holds more than each
    wake was given ("a scope grants no more than its name").
  - **Each wake keeps its own row.** The first turn runs, and the others
    end `folded`, pointing at it (`foldedIntoTurnId`). Each keeps its
    `sourceKey` under `UQ_bot_turn_source`, so a wake delivered twice is
    still one.
  - **The bound** is 10 events a turn; the rest wait for the next turn.
  - **A routine's run does not fold.** It keeps its run record and its
    overlap guard as they are.

What the owner sees: they write, the bot answers, they write again, and
nothing runs in between. Two minutes after the last answer, one message
says what moved while they were talking, or nothing does.

## 4. The chat: words only

In the quiet chat (tool calls hidden, the default), the events that wake a
bot draw no line:

| Event kind | Quiet chat | Tool calls shown |
|---|---|---|
| `session`, `pull_request`, `check_back`, `task`, `dream`, a `loop` run, a `goal` going on | no line; the turn reads as the bot writing to you, and a quiet one leaves nothing | the line, as today |
| `approval`, `question`, `form`, `github_ask`, `bot_message`, `bot_reply` | the line or card, as today | the same |
| a `loop` that stopped or expired, a `goal` that is impossible, exhausted or paused | the line, as today: these come outside any turn and need the owner | the same |
| `routine` | only what needs the owner, as today | the same |

The second and third rows stay because the person is part of them: a
card to answer, a person or another bot speaking, work that stopped. The events from the first row are not
lost: they are the card's Activity (§5). The export keeps them all, as it
does today.

What the wake is told changes too (the bot's wake prompts,
`apps/api/src/bots-chat/domain/prompts/sessions/wake.md` and
`wake-failed.md`, `plan/wake-task.md`, `github/wake-pull-request.md` and
`core/wake-check-back.md`): no opening line about
what it is about to check, and no fact that is true of every pull request
here (no GitHub checks, no deploy verified) unless the person asked about
it. A folded turn is told to write one message for all its events. This
is an agentic change, so it lands with cases in an eval first
(`scripts/evals/README.md`): the screenshots' merge, session-finished and
quiet check-back cases, scored on what the chat keeps.

## 5. The card: what happened, beside the chat

A button in the bot chat's bar (a right-panel icon beside the wrench)
opens a card at the chat's top right, as Synara's does. It floats over
the transcript below 1200px of pane and is docked above that. Whether it
is open is kept per device, as the wrench is.

Mockups (static, `quiet-wakes/mockup.html`, light and dark): the card
beside the chat, `quiet-wakes/card-light.png` and `card-dark.png`, and the
feed open, `feed-light.png` and `feed-dark.png`.

Each section is a label over one or two short rows, and hides when it
has nothing:

| Section | Its line | Opens |
|---|---|---|
| **Now** | what the bot is doing (the running turn), or "3 updates waiting · after you're done" with Run now | — |
| **Activity** | the last day: "PR #1156 merged · 3 sessions done", and "4 emails received" | the feed's Activity tab |
| **Watching** | "1 session · 1 pull request", and the next check-back | the feed's Watching tab |
| **Routines** | the next run: "Morning brief · 08:31" | the bot's Routines tab |
| **Recap** | the bot's latest four-sentence recap (`bots.md`, "A built-in catch-up") | — |

A gear sets which sections show, kept per device.

**The feed** opens in a pane at the chat's right, the side pane's frame
(`../console/side-pane.md`) with two tabs. **Activity** lists, newest
first, every event that reached the bot: what it was (a session finished,
a pull request merged, an email received, a check-back, a routine's run),
when, and what came of it: **told you** (a link to the message in the
chat), **quiet** (nothing new), **waiting** (held, §3) or **failed**. Each
row has a link to the thing (Open session, the pull request).
**Watching** lists the bot's subscriptions (what `list_watches` answers)
and its kept follow-ups (`bot-subscriptions.md` §7.4), each with Stop
watching.

**Where it comes from.** Every event is already a stored `bot_message`
with an `event`, and its turn already has an end. One new read,
`GET /v1/bots/:id/events`, pages them with the outcome joined, behind
`bots:read`. It is not `GET /v1/bot-activity`, which already answers which
bots are working or waiting on you. The card follows the workspace event
stream's `botTurn.changed`, which every wake's turn raises when it is
queued and when it ends. Some feed rows raise no turn change: a loop or
goal line outside any turn, a routine's skipped run. For those, one new
event, `botEvent.created`, is raised when such a message is stored,
behind `bots:read` like `botTurn.changed`. No poll.

**On a phone** the bar button opens the same sections as a sheet, and
the feed fills the screen.

### 5.1 As built (2026-11-30)

The owner asked to see it on the platform rather than in a mockup, so the
quiet chat (slice 1) and the card and the feed (slice 3) were built first,
with no change to the API:

- **The chat** hides the first row of §4's table while the tool calls are
  hidden (`isWakeEvent` in `apps/web/src/features/bots/lib/chat-turns.ts`).
  The guide says so (`routines-and-watches.md`).
- **The panel** is `ActivityPanel` in the design system, drawn by
  `BotActivityPanel`: a full-height 320px column at the chat's right, a
  hairline on its left edge, after Claude Code on the web's environment
  panel rather than Synara's floating card (the owner's call, 2026-11-30).
  Beside the chat in a window 1280px wide or more; over the chat's right
  edge, the same column, below that. Its button sits beside the wrench, and
  whether it shows is kept per device. Its sections: **Now** (a wake running,
  or how many wait), **Activity · last day** (one row per kind of thing, up
  to three), **Watching** (the bot's three newest active follow-ups, from
  `GET /v1/bots/:id/follow-ups?status=active&limit=3`, with when each is
  next checked, and "*n* more" from the page's total) and
  **Routines** (the next two runs). Recap is not drawn yet: nothing stores
  the bot's latest recap apart from its words.
- **The feed** (`BotActivityFeed`) replaces the card in a pane at the chat's
  right, one Activity list, newest first, each row a `StatusDot` saying what
  came of it and Open session for a session. Watching stays in the card.
- **Where it comes from.** The chat's own conversation read: every event is
  a stored message and its turn says what came of it (queued, running, told
  you, nothing new, failed, stopped). So the feed holds what the chat has
  read, and says older activity comes as the chat is scrolled up. The read
  §5 names (`GET /v1/bots/:id/events`) and `botEvent.created` come when the
  feed needs more than the chat's window. Watching lists follow-ups only:
  a bot's subscriptions have no read for the console yet.
- **Screenshots** of it on the local stack, light and dark, are beside
  this note: `quiet-wakes/console-activity-panel-1440-*.png`, the feed
  `console-activity-feed-1440-*.png`, and the panel over the chat at 900px
  `console-activity-panel-900-*.png`.
- **Still from before slice 2.** A wake queued behind other work shows the
  chat's own "Waiting" line and Stop, as any queued turn does, until the
  queue knows about the owner's conversation.

## 6. Slices

1. **Words only** (§4, the table): the quiet chat stops drawing wake
   lines. This is the console alone and is the smallest change that ends
   the spaghetti. The guide changes with it: `routines-and-watches.md`
   says "every wake is a line in the chat" and "the chat shows only
   'Checked on session …'", so it is updated and `pnpm generate:guide`
   rerun.
2. **Your task first** (§3): hold, yield and fold in the turn queue, with
   the wake prompts and their eval.
3. **The card and the feed** (§5): the read, `botEvent.created`, the
   card, the pane.

## 7. Questions, each with the default taken

- **How long a conversation holds wakes.** 2 minutes after the bot's last
  answer, at most 10 from the wake. Shorter makes updates come sooner
  and interrupt more.
- **Whether a session waiting for input waits too.** Yes, as a turn: the
  card's Now shows it at once, and the bot speaks when you are done. The
  alternative is to let `requires_action` skip the hold.
- **Yield only read-only turns.** A turn that has written finishes, so
  nothing is done twice.
- **Folded, or one message per event.** Folded: one message for what moved
  while you talked.
- **Card floating or docked by default.** Docked when the pane has room,
  so the card never covers the chat's words.
