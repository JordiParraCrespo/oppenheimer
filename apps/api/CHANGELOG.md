# @oppenheimer/api

## 0.4.0

### Minor Changes

- d633c54: When a host refuses a bot's call because a switch is off there (its screen, its
  browser, running commands, a program not on the allowlist, driving a terminal),
  the card that turns the switch on now comes up by itself, saying what refused.
  Before, it was up to the bot to ask, and a routine's run or a call you had just
  approved had no way to.
- 83ef7f6: A bot can be duplicated: `POST /v1/bots/:id/duplicate`, and Duplicate in a
  bot's menu (its sidebar row, its chat and its settings). The copy lands right
  after it, its name numbered ("Feynman 2"), set up as it is (description, a
  picked face, home host, model, approval level, learning, sections, `SOUL.md`,
  `INSTRUCTIONS.md`, skills, tool decisions and approval rules), with none of its
  chat, memory, routines, grants for one subject or channels, and opens on its
  Profile.
- 414bd14: A bot set to work on its home host has a home there: `<workspace>/bots/<bot-id>/`,
  laid out and kept by the runner. Each turn the API sends its manual
  (`AGENTS.md`, with `CLAUDE.md` linked to it), `USER.md` (About you and what
  every bot knows) and, for a new home, its `SOUL.md`, `INSTRUCTIONS.md` and
  `MEMORY.md`. The runner writes them, keeps the folders, links the bot's skills
  for Claude Code, files an old command folder's leftovers under
  `files/from-commands/`, and commits the home's own files after each turn to a
  git history outside it. Settings → Home host gains Where it works: In
  Oppenheimer, or In its home on its home host. `RadioGroupItem` takes
  `disabled`.
- 1c78fe2: A bot set to run on its host (`runtime: "host"`, through `PATCH /v1/bots/:id`) answers its owner as Claude Code in its own folder on its home host: the runner link carries the turn, its streamed output, its end and Stop; the runner runs it only in `full` exec mode, one turn per bot at a time; each chat resumes its own Claude Code conversation there. A contact's turn stays in the API.
- cb04ba6: A bot can send images to another bot: `message_bot` and `ask_bot` take
  `image_ids`, up to four images of the asking turn's own chat (a WhatsApp
  photo included). The receiving bot gets copies of its own on the message
  that opens its turn, sees them on that turn, and can look again or mail them
  later. An id that is no image of that chat, or a file that cannot be read,
  refuses the message, unsent.
- 5fb9f31: A bot turn that makes 50 tool calls without a word to the person, or a steer from them, stops as `adrift`: a new failure kind beside `stalled` and `loop`, which varied silent tool churn slipped past. It offers no retry, and a goal or a loop goes on past it with the turn's work kept.
- 6bc01b2: A bot turns a host's switches on when the person asks, instead of telling
  them to run `runner browser on` on the host.

  - `@oppenheimer/shared`: the link gains `host.settings.set` and
    `host.settings`, gated on the `host.settings` capability, with
    `HOST_EXEC_MODES`, `HOST_SWITCH_STATES` and `HOST_EXEC_ALLOW_MAX`.
  - `@oppenheimer/runner`: answers `host.settings.set` by writing the files
    `runner browser`, `runner computer` and `runner exec` write; a bad
    allowlist entry changes nothing (`EXEC_008`).
  - `@oppenheimer/api`: bots get `set_host_settings`, offered only on the
    owner's own turns and one card per call under Approve for me; the
    browser, computer, exec and terminal refusals point the bot at it.

- 9f58718: A bot's chat names the session each time the two exchange something. When a bot
  starts a session, writes to one, answers one or hears from one, that session's
  name and state stand over what it says next, with the tool calls shown or
  hidden, and a press opens it. A tool's line says the session's name instead of
  its id.
- 1fb0482: Why a bot's call did not do its work is said in the console's language: under the step and under an approved call's line, in the chat and in its export. So are why a card asks and, in the export too, why a subagent stopped. A host's or a provider's own error, Auto's own sentence on a card, and a refusal written for the bot, keep their words. A goal's or a loop's line quotes the first 80 characters of your words, so a phone shows what happened to it. An approved call that a system's limit stopped says until when.
- a735700: A bot's memory is edited beside its chat as `MEMORY.md`, one document with a
  fact a line, in what it always keeps in mind and what it noted along the way,
  each with who wrote it and when. A line changed, added or taken out changes that
  fact alone, all of them in one save (`PATCH /bots/{id}/memory`), which is
  refused with `BOTS_057` when one of the same facts changed meanwhile;
  the person then picks whose words stay. What was typed is kept on the device
  until it is saved. Learning, tidying and forgetting everything are in the
  file's menu. Bold and italic over code written on two lines take the words
  after it too.
- 53b5ffe: A child session gets a worktree of its own by default. `runner sessions run`
  (and the `start_session` tool) cuts the child's branch from the commit its
  parent's HEAD is at, in a worktree beside the parent's, instead of running it
  in the parent's folder: the two agents no longer write over each other's
  files, and the child starts from the parent's unpushed commits. `--here`
  keeps the old shared folder, `--base` cuts from a branch on origin. The
  commit travels as `startCommit` on `session.spawn` and on `session.create`'s
  checkout, and is kept on `session_checkout` so a create sent again cuts from
  it too.
- c07acf4: A session's agent can start a child the console lists under it. `runner
sessions run` from inside a session now asks the control plane for the child
  (`session.spawn`, answered by `session.spawned`); the control plane makes its
  row with `parentSessionId` on the parent's host, project, owner and
  permission, and refuses a tree deeper than 3 (SESSIONS_065) or a ninth running
  child (SESSIONS_066), which the agent reads as SESS_026. Without a link the
  child is made on the host alone, as before. The sidebar draws children under
  their parent, with a chevron that folds them away; a folded parent wears the
  amber dot while a child waits on you.
- b295c27: A Claude Code cloud session's chat reads in the console the way it reads in
  the Claude apps, your messages included, for every cloud session, not only the
  ones the console launched, and a reply typed in the console reaches the
  session at once.

  - `@oppenheimer/extension`: connected to Oppenheimer, it reads each moving
    session's event log from claude.ai with the sign-in in Chrome and sends it
    to the console, and posts the replies typed there on claude.ai as the
    person's message.
  - `@oppenheimer/api`: `POST /v1/sessions/cloud-events` (adopts a session it
    did not start), `POST /v1/sessions/cloud-replies/claim` and
    `…/{replyId}/release`; replies gain the `browser` delivery, and
    `GET /v1/sessions/{id}/cloud-chat` says which source it serves.
  - `@oppenheimer/shared`: the schemas for both.
  - `@oppenheimer/frontend-consumer`: the cloud chat reads again from its first
    line when the extension's lines replace the hook's, and shows a reply the
    extension posted as sent until it is back.
  - `@oppenheimer/web`: the repository hooks the setup panel hands out run from
    the project root, and the privacy page says what the extension now carries.

- 8d6958c: Analytics no longer counts a forked Codex conversation's history twice.

  - `@oppenheimer/runner`: a fork, or a subagent given its parent's history,
    reports only its own tokens, tool calls and plan readings, and the tokens
    Codex wrote to its cache are reported apart from plain input.
  - `@oppenheimer/shared`: `usage.reported` says how it was counted
    (`counting`, 1 when absent).
  - `@oppenheimer/api`: a bucket counted a newer way replaces the stored one,
    so open sessions are corrected once their runner updates.

- 8a61e25: Settings → Hosts shows what is wrong with a connected host and what to do about
  it: a disk almost full, a service that will not start again, sessions that are
  not being saved, a crash this week. The runner is asked for the checks of
  `oppenheimer-runner doctor` over its link (`GET /v1/hosts/{id}/diagnosis`).
- d26797d: A bot that works on its home host now says when that host doesn't give bots a full shell, and links to its Home host page instead of offering Retry. A goal pauses because it needs you and a loop stops, rather than running into the same refusal. The failure kind is `host_blocked`. `ChatErrorAction` takes a `render`, for an action that is a link.
- 53c25da: A session's long messages reach a bot whole, instead of cut to 1,500
  characters a part, 12,000 a page, or the chat view's 24 KB.

  - `@oppenheimer/shared`: a transcript page gains `startCursor`, which reads
    the page again from its first entry; `transcript.page` documents the
    pieces a long text comes in (`continues`).
  - `@oppenheimer/runner`: a page read on request sends a Claude Code text
    over the chat view's cut whole, in pieces across entries of its line,
    each saying at which byte it continues; a pasted prompt over it is no
    longer cut with nothing saying so.
  - `@oppenheimer/api`: joins those pieces before redacting, and keeps one
    after a gap apart, marked cut. `read_session_transcript` answers within
    its size limit and stops with a resume cursor that picks up at the exact
    character, so successive answers join back into the whole text.

- de6ee5d: A milestone has a start and an end: an optional `startDate` beside
  `targetDate`, which is its end. When both are set the start is on or before
  the end; the API refuses otherwise. Edit milestone asks for Start and End,
  and the Milestones timeline draws a band from a milestone's start day to its
  diamond.
- 404b018: A bot's promise to check back is a kept follow-up (#1150): stored, read and
  cancelled, its checks going on without the bot calling again.

  - `@oppenheimer/shared`: `BOT_FOLLOW_UP_STATUSES`, `BOT_FOLLOW_UP_OUTCOMES`,
    `BOT_FOLLOW_UP_NOTIFY` and their limits; a `check_back` event may say
    `ended: 'expired'`.
  - `@oppenheimer/api`: the `bot_follow_up` table; `check_back` takes a
    condition, a deadline and when the person hears, and reuses an active
    follow-up of the same condition; the new tools `report_check`,
    `list_follow_ups` and `cancel_follow_up`; `GET /v1/bots/:id/follow-ups`
    and `POST /v1/bots/:id/follow-ups/:followUpId/cancel`; `BOTS_051`.
  - `@oppenheimer/api-client`: `findBotFollowUps` and `cancelBotFollowUp`.
  - `@oppenheimer/translations`: the `BOTS_051` message.

- cd41613: A session whose agent asks a question or a permission is waiting on you as soon as the runner confirms the block, not 30 s later. With the runner's 3 s confirmation it reaches the Inbox 6–13 s after it is drawn (measured on a real runner), without a reload.
- 00d1b78: A routine's card says why it was quiet: how the Gmail account it waits on is
  doing, and how each recent run ended, apart from each other.

  - `@oppenheimer/api`: the minute's mail poll keeps one `gmail_watch_check`
    row per watched account (last good read, last failure and why, last history
    reset) and a Gmail connection answers its `watch` state; a bot's routines
    answer `recentRuns`, skips included, each with its `report` (`quiet` or
    `replied`) and its Inbox `notice` (`sent` or `failed`), read from what the
    turn kept.
  - `@oppenheimer/shared`: `ROUTINE_RUN_REPORTS`, `ROUTINE_NOTICE_OUTCOMES`,
    `GMAIL_WATCH_STATES` and `GMAIL_WATCH_FAILURES`.
  - `@oppenheimer/design-system-web`: `RoutineCard` takes `details`.
  - `@oppenheimer/web`: the Routines tab draws the account's health and the
    recent runs under each card.

- f2db654: A role's deny whose conditions cannot be evaluated is no longer ignored. The
  permission engine silently skipped conditions it does not support, so a deny
  written with `$or` denied nothing.
  Creating or editing a role now refuses such conditions with `VALIDATION_FAILED`,
  naming where each is. A rule already stored with them fails closed: an allow
  grants nothing, and a deny applies to every record of its subject.

  Two replacements of a person's roles at once no longer leave both sets, or fail
  on a role they share, and a role is created in one transaction with the version
  that invalidates cached permissions.

- 160986f: A session started from a task is named after the task's title (cut to the
  200 UTF-16 units a session name holds, never inside an emoji), unless the request names it. The prompt stays
  the title and the notes; the namer no longer guesses a title for it.
- a602949: A task an agent made waits in Plan's Inbox until its person takes it up.

  - `@oppenheimer/api`: `task` gains `origin` (`person` | `agent`) and
    `triagedAt` (migration `AddTaskOriginAndTriage`). A task made by a bot or on
    an API token or OAuth grant is the agent's and waits; the person (a browser
    session) takes it up by giving it a TODO day, starting or linking a session,
    or `POST /v1/tasks/:id/triage` (`tasks:write`). Task responses carry both
    fields. The bots' plan tools call the first column "Not started".
  - `@oppenheimer/shared`: `TASK_ORIGINS` and `TaskOrigin`; the bundled guide.
  - `@oppenheimer/api-client`: regenerated (`triageTask`, the two fields).
  - `@oppenheimer/frontend-consumer`: `TaskEntity` gains `origin`, `triagedAt`
    and `awaitsTriage`; the Inbox reads the board's tasks and lists a waiting
    one as a `task` item; `useTriageTask`.
  - `@oppenheimer/web`: the Inbox's task card (Put on today, Start session,
    Dismiss, Open task) and a Tasks type; Delete on a task also dismisses it
    (`takesUp` on the mark actions' table), while Mark as done stays a mark.
  - `@oppenheimer/translations`: `inbox.type.task`, `inbox.from.task` and
    `inbox.task.*`.

- 0df0362: A call you approved that then fails says "It failed" in the bot's chat, with
  why ("Exit code 1"). Before, a command that ended with an error, or one its
  host refused, read "Done".
- 766277c: Analytics' breakdown pages on the API: `GET /v1/analytics/breakdown` answers one page of sessions, tasks or projects and their total, so every session in a range can be reached rather than the first 500, and `GET /v1/analytics` no longer sends the list.
- a357700: `GET /v1/analytics` answers a person's Analytics over a range of days in
  their zone: time open and attended, tokens and cost at API prices, the
  plan's 5-hour and weekly share, models and tool calls, by day, session,
  project and task, and the range before with `compare=true`. Prices come
  from `MODEL_PRICES` in `@oppenheimer/shared/pricing`; a model without a
  row has no price, never a guess. Plan's Stats now prices the tokens of
  turns that reported no cost from the same table.
- 65239ad: Analytics is a rail item: over today, 7, 30 or 90 days, your attended and
  open time, what the agents' tokens would cost at API prices, how far they
  moved the plan's weekly and 5-hour windows, their tool calls, time and
  tokens by day, the models and tools they used, and where it went by
  project, task or session, each against the range before. `formatUsd` and
  the stats chart helpers move to the platform kit, with a new
  `formatWorkTime`, and the stat card's change line (`StatChange`), the token chart's model lines
  (`modelSeriesOf`) and `formatPoints` are shared by both screens.
  A line or area chart with more than eight points labels an evenly spaced
  subset of them, ending on the last.
  A chart of a single point keeps its dots on, so a one-day range shows its values.
  It opens on four large figures, then the last 52 weeks as a grid of dots
  with the longest and current streaks and a bar per week, the busiest
  models ranked with their agent's mark beside a share-of-tokens ring, and a
  dial of the hour the agents write the most messages in. The analytics read
  answers `messagesByHour`, and the design system gains `ActivityGrid`,
  `HourDial` and `WeekBars`.
- 4158d80: Analytics' Sessions tab counts every session in the range, not the 500 most recently active, and pages its table on the API: `GET /v1/analytics/sessions/breakdown` answers one page of sessions, tasks or projects and their total, and `GET /v1/analytics/sessions` no longer sends the lists or `truncated`.
- 9cfd33b: AI's Tools page ranks and pages on the API: `GET /v1/analytics/tools` sends the tools that grew most and the ones that failed most often, ranked over every tool, instead of the whole list, and `GET /v1/analytics/tools/breakdown` answers one page of every tool and their total.
- 4893e54: Antigravity is a third cloud a host starts, beside Claude Code's and Codex's:
  New session's Cloud lists it, and a host whose runner names
  `session.cloud.antigravity` opens the task in Google's Remote Agents with its
  own signed-in `agy --remote-agent --project=<the session's project>`, on the
  owner's Google AI Pro or Ultra plan. The session keeps the remote project
  (`launch.remoteProject`), hosts report `startsAntigravityCloudSessions`, and
  the runner fails a start with `SESS_024`, or `SESS_025` when `agy` is not
  signed in.
- db4efe1: Ask a bot from Slack: each bot can have a Slack app of its own (bot settings → Slack), created from a manifest the console fills in, its bot token and signing secret sealed under `SLACK_TOKEN_KEY`. The owner links their Slack user with a one-time code sent in the app's DM; then a mention in a channel or a DM wakes the bot, which answers in the thread (`POST /v1/slack/events`, signed). Anyone else is ignored. A channel turn that ends on an approval card links to it, on Telegram and WhatsApp too.
- 164e75c: `GET /v1/automation-runs` answers `{ data, meta: { total, page, limit,
totalPages }, counts }`, the shape `GET /v1/automations` answers, in place of
  `{ items, total, page, limit, counts }`. Every list on `paginationSchema`, and
  the runs list, refuse a `page` past `PAGINATION.MAX_PAGE` (1,000,000) as a 400
  instead of handing Postgres an `OFFSET` it cannot read.
- 0594e44: The automations runs list takes the same period picker as Analytics: Today,
  Yesterday, 7 and 30 days, or any days up to 90 in its calendar. `GET
/v1/automation-runs` takes `from`, `to` and `timeZone` (calendar days, which
  win over `window`). `DateRangePicker` gains `size="sm"` and `dirty`, a filter
  row's token; project Stats uses its compact trigger.
- e4aeb91: The automations, a bot's routines, the watched repositories and the review
  sessions are read past their caps. `GET /v1/automations` and `GET
/v1/routines` answer one page with its total, each status pill's count and
  the facets, filtered by status, trigger and a search (`q`) in SQL; `GET
/v1/bots/:id/routines` answers a page, and with `order=next` the routines
  that run next; `GET /v1/pulls/repositories` takes `watching` and `q` and
  answers a page by name; the review-sessions figures count every review of
  the period, and their `complete` flag goes. The Automations and Bot routines
  tabs page in the address and draw the API's counts; the sidebar, a bot's
  Routines tab, Settings → Watched repositories and the phone's list read a
  page at a time with Load more; the Runs tab's Automation facet and Watch
  repositories search the API and say how many more there are; the Calendar
  walks every scheduled automation and says when it could not. `opp
automations list` reads every page and takes `--status` and `--search`; the
  MCP server's `list_automations` takes `page`, `limit`, `status` and
  `search` and answers the page.
- ad7e6ac: A session's sidebar row turns blue when its agent's turn ends, and goes back to plain once you open the session. The API reads a turn's end off the agent's observed state (working or blocked, then at its prompt) and records it as the session's report, so the session is `ready-for-review` until it is read; `POST /sessions/:id/report/acknowledge` reads it, and the console calls it while the session is open and its tab is in front. Until now nothing wrote a report, so no session ever turned blue. No runner release is needed.
- 7b0e91d: A bot answers a yes before it does the work. Approving a Needs input card
  now queues, with the decision, a short turn where the bot says it is on it
  in its own voice ("On it, archiving those 25 now."), while the approved call
  runs; that turn's tools refuse to run and it has two round trips. The chat
  holds the call as a live line with its clock ("Running: …") under that
  sentence until the report lands, and the report's line reads "Done: …" (or
  "It failed: …") instead of a second "You approved". An approval event says
  which of the two lines it is (`stage`: `started` or `finished`); an "on it"
  turn whose call already ran ends without a word.
- 1d57cbf: A bot's Needs input card is a request with server-chosen decisions. The
  approval carries `availableDecisions` (`approve`, `approve_for_subject`,
  `approve_always`, `deny`, `stop`, in the order to draw them) and
  `POST /v1/bots/:id/approvals/:approvalId/decision` accepts only those
  (`BOTS_030` otherwise; the older `approve` with a `reach` still works).
  `deny` gives the bot a turn to carry on from; `stop` gives it none, writes
  the decision as a chat line outside any turn and asks the asking turn to
  stop. Every decision, and a card retired by a new message, is broadcast on
  the bot's stream as `approval_resolved`, so each open chat takes the card
  down at once and draws the decided line until the stored one lands; an
  approval event names its card (`approvalId`). The card draws its buttons in
  the API's order with keys (`y`, `p`, `a`, `n`, `c`), and a card raised while
  the bot's text is half a line waits for the line to end, at most 600 ms.
- 43193e4: A bot babysits the work it hands off. The stall check five minutes after
  `start_session` or `send_to_session` is now the first of up to six checks:
  while the task runs, the bot is woken every ten minutes to read what the
  agent has done against its task, ends quietly (`nothing_to_report`) when it
  is on track, and tells the person when the agent went idle, loops, drifts,
  waits or fails. The chat shows "Checked on session “X”" (a new `progress`
  session event state). Asked to monitor a session, a bot now looks at once.
- 6548ae9: A bot's browser hands sign-ins to the person and submits only what was
  approved. `use_browser` gains `handoff`: the runner opens the same profile,
  at the same page, in a window on the host's screen and refuses the bot until
  the person closes it, then carries on there. Every page names its state, and
  a ref from another state or whose control changed is refused. A control that
  buys, books or sends cannot be clicked; the new `submit_in_browser` tool
  presses it on a card of its own, only while the page still shows the
  approved details, and reports success only when the confirmation shows.

  On the link: the `browser.verified` capability, `snapshot`, `label`,
  `details` and `confirm` on `browser.act`, `snapshot`, `handedOff`,
  `submitted` and `consequential` on `browser.page`, and `BROWSER_006`–`009`.

- a2d35a8: A bot can drive a browser of its own on a host. `use_browser` does one thing
  (open an address, read the page, click or type by an element's ref, press
  keys, scroll, go back, wait, close) and returns the page: its title and
  address and everything on it that can be acted on, each with a ref. A model
  that reads images also gets a picture of the page; one that does not browses
  by text.

  The host decides: nothing happens until the person there runs `runner
browser on` (`runner browser` shows the setting and the browser a bot would
  get). The runner starts the host's Chrome, Chromium or Edge headless, one per
  bot with a profile of its own, and drives it over the DevTools protocol.

  On the link this is `browser.act` / `browser.page`, gated on the new
  `browser.use` capability. Refusals are `BROWSER_001` (off on the host),
  `BROWSER_002` (no browser installed), `BROWSER_003` (the action does not fit
  the page), `BROWSER_004` (the browser or the page failed) and `BROWSER_005`
  (the setting cannot be read).

- e75f5fd: A bot's chat reaches its whole history: scrolled to the top, the console reads the page of messages older than what it shows and lays it above, keeping your place, until the chat's first message. Until now the chat only ever showed its newest 100 messages, so a bot whose routine writes every half hour hid the conversation behind it. `GET /bots/:id/conversation` takes `before` (a message id, the oldest the reader holds) for the page older than it, and answers `hasOlder`.
- bb76bed: A bot checks back on anything it delegated or waits on. Its new `check_back`
  tool (`about`, optional `minutes`; never asks, scope `bots:write`) wakes it
  later with a turn of its own (origin `check_back`, background lane) to look
  at a session, a pull request, a deploy, a person or a cloud run: at the time
  it names, or on a backoff of 5, 10, 20, 40, 80 minutes then every 120, one
  look a turn, for 24 hours from the first. A look's own call goes on with
  its chain; once the thing is done the bot stops calling and the chain ends.
  The look is a delayed job on the new `bot-check-backs` queue, its turn keyed
  `check_back:<chain>:<step>` so a retry wakes the bot once. The chat opens
  each look with "Checked back on: …" (a new `check_back` event kind), and
  the system prompt now has a bot call `check_back` whenever it says it will
  check, report or carry on later.
- fe1af72: Bots get `close_session`: a bot can close a session it started, most often one that failed, through the sessions' own close (each branch pushed, the worktree removed, unpushed work kept unless `accept_unpushed_work`). It asks first like the other session tools, and a session the person, an automation or a review started is refused before any card. The `failed` wake now offers it once the person has been told.
- 6578861: Bots: `start_cloud_session` takes an `agent` and starts Codex's cloud
  (`codex cloud exec` from a host, with an optional `codex_environment`) and
  Cursor's (launched on the owner's own Cursor key, no host, an optional
  `model`) as well as Claude Code's, through the same commands the console, tasks
  and automations use. `get_session` shows a Cursor session's link, status and
  pull request, and says a session with no host runs in its vendor's cloud.
- 3ae8334: Bots: `start_cloud_session` and each entry of `start_cloud_sessions` take
  Claude Code's `model`, `effort` and `permission` (`ask` or `auto`), and any
  cloud's `base_branch`, so a batch launches what single starts would. The
  runner passes a Claude Code cloud start's model, effort and Auto to
  `claude --cloud`; it had dropped them, for the console's cloud starts too.
  Full access is never sent: Claude Code refuses a cloud session that
  bypasses permissions.
- 1df2b19: Long pastes in a bot's chat, the way Claude Code and Codex hold them.

  - `@oppenheimer/web`: the bot composer holds a paste over 1,000 characters or
    10 lines as one label, `[Pasted text #1 +1000 lines]`, and sends the pasted
    text in its place; Backspace or Delete takes a label out whole. A message
    longer than a bot takes keeps send off and says so. A long message you sent
    is folded in the chat to its first twelve lines, with Show all.
  - `@oppenheimer/shared`: `BOT_MESSAGE_MAX` is 80,000 characters (was 16,000),
    room for a pasted log of a thousand lines or more, and never larger than the
    history a turn re-sends.
  - `@oppenheimer/api`: the JSON body limit is 512 KB (was Express's 100 KB), so a
    message at that length reaches the API.
  - `@oppenheimer/backend-core`: `SanitizePipe` strips tags with a linear scan;
    its regex took quadratic time on a body of unclosed `<`.
  - `@oppenheimer/mcp`: `ask_bot` takes the same longer message.
  - `@oppenheimer/translations`: `bots.chat.pasted`, `bots.chat.fold`,
    `bots.chat.tooLong`.

- 2df8f16: A Computer tab in a bot's settings: the files in its home and the jobs it started there, read off its home host, each file or job log opening to read.
- 172b7ab: A bot can use a computer on a host. `use_computer` does one thing on the
  host's screen (look, click, double-click, right-click, drag, scroll, type,
  press keys, wait) and returns a picture of the screen after it, which the
  bot's model reads before its next step.

  The host decides: nothing happens until the person there runs `runner
computer on` (`runner computer` shows the setting and the screen a bot would
  get). A Mac's main display is driven through `screencapture` and `osascript`
  and needs Screen Recording and Accessibility; a Debian or Ubuntu host needs
  `xdotool`, ImageMagick and `xauth`, and gets a virtual screen (Xvfb) when it
  has no display; a Wayland session is refused.

  On the link this is `computer.act` / `computer.screen`, gated on the new
  `computer.use` capability. Refusals are `COMPUTER_001` (off on the host),
  `COMPUTER_002` (no screen the runner can use), `COMPUTER_003` (the action
  does not fit), `COMPUTER_004` (the screen could not be read or used) and
  `COMPUTER_005` (the setting cannot be read). A bot tool's answer can now
  carry images to the model, through both engines.

- db21b92: A bot can drive a terminal. `open_terminal` opens a blank-terminal session
  on a host. `type_in_terminal` types text there, presses named keys, waits for
  a pattern or a few seconds, and returns the screen. `read_terminal` returns
  the screen without typing.

  On the link this is `terminal.drive` / `terminal.screen`, gated on the new
  `terminal.drive` capability. The runner takes it only for a session whose
  window 0 is a plain shell, and only when the host's `runner exec` mode is
  `full`. Refusals are `EXEC_006` (the mode is not `full`) and `EXEC_007` (the
  session is not a blank terminal).

- 4c75b47: A bot can ask its owner to fill a form. `ask_form` puts a title, a line on
  what it is for, one to eight typed fields (`text`, `textarea`, `number` with
  bounds, `select`, `email`, `date`) and the button's word on a card of its
  own, and ends the turn, the way `ask_user` does. The form is a `bot_form`
  row: `GET /v1/bots/:id/form` reads the waiting one, and
  `POST /v1/bots/:id/forms/:formId/submit` and `/dismiss` decide it
  (`BOTS_046` to `BOTS_048`); the values are read against the fields, and a
  bot has one card up at a time of any kind. The next turn, of origin
  `question`, is told each value fenced as data, and the chat draws a `form`
  event with each field's label over the value sent. The console fills it with
  React Hook Form over `botFormInputSchema`, checking each field as it is
  left, and says "Sent" for a moment before the record takes its place.
- 344ce8c: Bots get built-in commands, as Claude Code has, and `/goal` is the first.

  - `@oppenheimer/api`: a message `/goal <condition>` sets the bot's goal on
    the turn it queues, with up to 20 continuations, and that turn starts on
    it. After each turn of a goal, a reviewer on the bot's own model reads the
    conversation and says met, not met or impossible; met and impossible end
    the goal with a line and the reviewer's reason, not met queues the next
    continuation with that reason. A reviewer that fails is no verdict and the
    goal goes on within its limit. `/goal` alone and `/goal clear` are refused
    as messages (`GENERIC.ARGUMENT_INVALID`). `set_goal` takes up to 20
    continuations; `bot_goal` holds a 2,000-character condition
    (`WidenBotGoals`).
  - `@oppenheimer/shared`: `BOT_BUILT_IN_COMMANDS`, `botGoalCommandOf` and
    `BOT_GOAL_CLEAR_WORDS`; `goal` is a reserved skill name;
    `BOT_GOAL_ACTIVITIES` gains `met` and `impossible`;
    `BOT_GOAL_OBJECTIVE_MAX` is 2,000, `BOT_GOAL_CONTINUATIONS_MAX` 20, and
    `BOT_GOAL_CONTINUATIONS_PERSON` is new.
  - `@oppenheimer/web`: the composer's `/` menu lists the built-ins under
    Commands before the skills; `/goal clear` stops the goal without sending
    anything, and `/goal` with no condition keeps send off. Goal lines draw
    met and impossible, and the reviewer's reason.
  - `@oppenheimer/translations`: `bots.chat.goal.needsCondition`,
    `bots.chat.event.goal.met` and `impossible`, `bots.chat.slash.builtInLabel`
    and `builtIn.goal`; `bots.chat.slash.menu` names commands too.
  - `@oppenheimer/api-client`: the goal event's `activity` and `reason`.

- d314623: Follow-ups to unbounded bot turns and goals:

  - A goal whose turn a provider refused for a limit with a known end (a rate
    limit's reset, a spent plan window's) waits until then and goes on by
    itself; it pauses for Resume only when no time is known.
  - The job that decides a goal turn's end is idempotent: run twice, it counts
    the turn once and queues one continuation.
  - Turns nobody waits on (a goal's, a loop's, a routine's, a wake's) run on a
    new `bot-background-turns` queue with its own worker, so a long one never
    holds a slot a person's message waits on.
  - A turn that compacted mid-turn shows one quiet trace line among its calls,
    with the tokens before and after (a new `compaction` message event).
  - The live line of a turn at work draws a thinking orb (`thinking-orbs`, MIT),
    its "composing" animation, in place of a spinner. `TraceLive` takes a
    `glyph`, the agent glyph when none is given, and a bot's clock reads "6s",
    "1m 5s" instead of "00:06".

- d5d4fd4: A goal held for a system's rate limit says so on its banner.

  - `@oppenheimer/api`: the goal records the wait its next decision is held
    for (`bot_goal."waitingFor"`, `"waitingUntil"`, migration
    `HoldBotGoalOnRateLimit`), set in the transaction that stages the held
    decision and cleared in the one that claims the next continuation;
    `BotGoalResponseDto.waiting` (`{ system, until }`, or null).
  - `@oppenheimer/api-client`: `BotGoalWaitingResponseDto`, and `waiting` on
    `BotGoalResponseDto`.
  - `@oppenheimer/shared`: `BotGoal.waiting`.
  - `@oppenheimer/web`: the goal banner draws a clock and "waiting for Gmail
    until 10:02" in place of the count while the goal waits.
  - `@oppenheimer/translations`: `bots.chat.goal.waiting`.

- c5c09d0: A bot can set itself a goal. `set_goal` and `end_goal` are new tools, and
  the goal is stored in a new `bot_goal` table, one per bot. When a turn ends
  with the goal open, a `goal` turn is queued to continue it (at most 5, or up
  to 10 if the bot asks). The continuation runs as the owner with the setting
  turn's reach, and is keyed so it is queued once. A continuation cannot set
  a new goal.

  The goal ends with a line in the chat when the owner stops it
  (`DELETE /v1/bots/:id/goal`, which also cancels a continuation still
  waiting), when its continuations run out, or when a turn of it fails or is
  stopped. `GET /v1/bots/:id/goal` reads it. The console shows it above the
  composer with Stop (`useBotGoal`, `useClearBotGoal`), and draws its lines
  as goal events.

- 3b123c6: A bot that works on its host answers a contact or a group there too, as a guest: Claude Code in an empty folder of the runner's, outside the bot's home, with no tools, no MCP server and none of the host's settings, `CLAUDE.md` files or memory.
- f772824: Bots are proactive by default: as soon as a bot
  has a job (its `INSTRUCTIONS.md` first written, at its creation or later),
  it is given a **Heartbeat** routine that wakes it once an hour, at a minute
  spread by its id, to check in on what it looks after (its plan, sessions,
  watched pull requests, mail), act on what needs it and `notify` what the
  person must know. A beat with nothing to say calls the new
  `nothing_to_report` tool and writes nothing; the tool is offered only on
  turns nobody is waiting on. The instructions document raises
  `BotJobSetDomainEvent` on the outbox with that write, carrying the writing
  credential's scopes, which the heartbeat keeps.
- 1819aa6: Bots no longer get a **Heartbeat** routine by default.
  The migration `PauseDefaultBotHeartbeats` moves
  every heartbeat still on its hourly trigger to twice a day, 09:00 and 18:00
  in the zone its owner last wrote from, and pauses every running one, so it
  stops spending a model turn an hour; the owner turns it back on and changes
  its times like any routine. A scheduled beat with nothing new in the bot's
  chat since the last one is skipped as `idle` without a model turn. Run now
  always runs.
- 56e6932: A bot's home moves with its history: the runner keeps a git bundle of it on the control plane after each commit, and a host given a home it has no history for restores it from there.
- 8b5b8b6: A bot that works on its host can start a job with `opp job start` that outlives its turn: the runner runs it, publishes what it made on success, commits it, and the bot is woken in the same conversation with how it ended.
- 4d7fcfc: A bot's revisions, cards and follow-ups page on the API: `GET /v1/bots/:id/documents/:name/revisions`, `GET /v1/bots/:id/approvals` and `GET /v1/bots/:id/follow-ups` answer `{ data, meta: { limit, nextCursor } }`, newest first by a keyset cursor, so the rows past the old caps (100 revisions, 50 cards, 50 follow-ups) can be reached. The follow-ups take a `status` filter and say how many are in it (`meta.total`). Settings → Instructions loads older revisions on demand, the activity panel's Watching reads the three newest active follow-ups and how many more, and `opp` and the MCP server read the cards' page.
- be15bdc: `/loop`, the third built-in command for bots: a prompt run now and again
  every interval, from a minute to a day, or when the bot says, until it is
  stopped, the bot ends it or it expires after 3 days.

  - `@oppenheimer/shared`: `loop` joins `BOT_BUILT_IN_COMMANDS`;
    `botLoopCommandOf` reads `/loop [interval] [prompt]` and `/loop stop`; the
    `BotLoop` and `BotLoopEvent` types, the `loop` turn origin and the
    `BOT_LOOP_*` bounds.
  - `@oppenheimer/api`: `bot_loop` (`AddBotLoops`), one per bot, set with the
    `/loop` message's turn; each run a background turn keyed by the loop and
    its number, queued by a delayed job that claims the loop's count and next
    run with it, skipped while the last run is busy; a run's end decides
    whether the loop ends; the bot's `schedule_loop` and `end_loop`;
    `GET` and `DELETE /bots/:id/loop`. `/loop stop` and an interval out of
    range are refused as messages.
  - `@oppenheimer/frontend-consumer`: `useBotLoop`, `useClearBotLoop`, loop
    events.
  - `@oppenheimer/web`: `/loop` in the `/` menu; the loop over the composer
    with how often it runs, when next and Stop; `/loop stop` runs there; a
    line for each run and for how the loop ended.
  - `@oppenheimer/translations`: `bots.chat.loop.*`, `bots.chat.event.loop.*`,
    `bots.chat.slash.builtIn.loop`.
  - `@oppenheimer/api-client`: `findBotLoop`, `clearBotLoop`.

- 38ffaaf: A bot's memory facts have a tier and a scope. A `profile` fact is in the
  prompt every turn (the newest 60); a `log` fact is looked up with `recall`.
  A `bot` fact is the bot's own; a `person` fact is about its owner, and every
  bot that person made in the workspace reads it, while it stays the row of the
  bot that learned it. `bot_memory_fact` gains `tier` and `scope`;
  `remember` takes `tier` and `about`, the memory routes take and return
  `tier` and `scope` (with `botId`), and `PATCH` changes any of the three.
  Settings → Memory tags each fact, moves it from its row's menu, and shows
  facts the owner's other bots shared, muted and read-only.
- e315b92: A bot tells the person a line in the Inbox. Its new `notify` tool keeps the bot's latest line in `bot_notice` (one row per bot, a new id with each notice), raises `botNotice.changed` on the workspace stream, and `GET /v1/bot-notices` reads each bot's notice on the bots the caller may read, newest first, at most 50. The Inbox lists it as a `botNotice` item keyed `botnotice:<bot>:<notice>`, with Open chat and Done, counted under the Type facet's "Bots" (was "Bot approvals").
- 4fadd8f: Bots can look up local businesses on Google Places (issue #1140).
  `places_search` finds the branches of a name with their addresses, and
  `place_details` reads the branch the bot resolved: its hours on the date
  asked, special hours included. Typed hours such as `PICKUP` stay a separate
  schedule, and a named service inside a shop (a carrier's counter) is reported
  as unknown until the operator's own page says otherwise. Searches go only
  where the person said or shared. Both tools use the workspace's own Google
  Places key, added in Settings → Model providers (a new `google_places`
  provider); a rate limit is `BOTS_052`. Bots stay within Google's free Places
  calls each month (`places_usage`, `GET /v1/places-usage`), so Oppenheimer's
  own calls are never billed; the key's row in Settings shows this month's count.
- b6576e2: A bot can follow a project's tasks, or one milestone's. `watch_project
{ project_id, events?, purpose? }` and `watch_milestone { milestone_id,
events?, purpose? }` subscribe it, and their `unwatch_` pairs stop it;
  `list_watches` lists them beside sessions and pull requests. Each change
  Plan logs on a task there that the bot named in `events` wakes it with one
  queued turn: by default a task added, moved column, done, reopened, blocked,
  unblocked or deleted (`BOT_TASK_WAKE_DEFAULT`), and on request a new due
  date, a move to another project or milestone, or a session attached. The
  wake names the task, its title (fenced), the columns and whether the person
  made it, never its notes. A change the bot made itself never wakes it, and
  there is no wake limit. A milestone deleted deletes its subscriptions; one
  whose owner can no longer read the project or milestone ends at its next
  wake.

  A task now raises `TaskActivityLoggedDomainEvent` for each change its write
  logs to `plan_event`, in the same transaction. `bot_subscription` gains the
  `project` and `milestone` kinds and a `taskEvents` list, held to the kind by
  `CHK_bot_subscription_subject`. The chat draws the wake as one line, "“Ship
  the docs” moved from Not started to In progress", from a new `task` event
  kind.

- d1408d8: Bots get `product_lookup`, read-only: given an exact model, its variant's
  attributes, a market (Spain first) and an optional item-price limit, it reads
  the retailer pages a web search found and verifies only the offers each page's
  own structured data states for that model and variant, with their price, stock
  and seller. A family price, a stale, out-of-stock or unstated-stock offer is
  left out with why; the item price and the delivered total are said apart.
  No checkout or price tracking.
- a51a958: A bot can manage projects from chat (issue #647). `create_project` and
  `update_project` make a project or change its name, repositories and
  default host and agent, refusing a name another project already has unless
  the person asked for a second one; `archive_project` asks the person under
  every preset, one call at a time, and names a project's open sessions
  instead of raising a card it would refuse; `move_session` lists an existing
  session under another project, or Unassigned, keeping its id, history,
  state and worktree. Each goes through the projects' and sessions' own
  commands and the request schemas the console validates with. `get_project`
  now shows each repository's installation and repository ids.

  Making, changing or archiving a project raises `project.changed` on the
  workspace stream (`ProjectChangedDomainEvent`, staged on the outbox with the
  write), and the console re-reads its projects on it, so the sidebar shows a
  project a bot made without a reload.

- fb3681f: Bots sound more like a teammate and say less. A new bot greets you for the time of day, suggests a name of its own, and after a first task mentions once that it has no name yet; new bots take a physicist's name at random. Every bot leads with the outcome, adapts to how technical you are, tries another way when something fails, keeps your preferences as standing rules and passes them to the coding sessions it starts, shares only what someone else needs when it writes to them for you, and notifies you only for what you asked about or what needs you.
- 019ca3f: The bots' system prompt is rewritten section by section, in the order the owner locked (#1351): who the bot is, how work is organized, doing the work, how it delegates, working with sessions, how it talks, what it remembers, when something breaks, what it can do and the rules. Repository work goes to a cloud session by default; memory notes, and the dream's rewrite of them, are facts rather than orders; the bot may tell the person which model it runs on.
- 40ff224: The bots' skills section, getting started and documents take the texts locked in #1351: a friendlier first day that does real work first and suggests a name with character, and the documents (persona, job, about the person, what the bot remembers) last before the conversation. How a new bot keeps its name, persona and job moves into those tools' descriptions.
- b283349: A bot can follow a pull request. `watch_pull_request { repository, number,
purpose? }` subscribes it to an open pull request of a repository its owner
  can read through the workspace's GitHub installations, and
  `unwatch_pull_request` stops it; `list_watches` lists pull requests beside
  sessions. A failing or passing check, a submitted review, a comment or the
  merge on it wakes the bot with one queued turn per stored GitHub event, made
  only of the event's metadata (kind, number, repository, check name and
  conclusion, review state, actor login, each held to what GitHub allows) and
  never anyone's words; the bot reads them with `get_pull_request`. Our own
  app's events wake nobody. A merge ends the subscription after its wake; the
  wake limit (20) and the per-bot limit (50, sessions and pull requests
  together) are the session watches'.

  `bot_subscription` gains the `pull_request` kind: `resourceId` is nullable,
  and `githubRepoId`, `pullNumber` and `repositoryFullName` name the pull
  request, tied to the kind by `CHK_bot_subscription_subject`, with a unique
  index per bot and pull request and an index for the webhook's read. The chat
  draws the wake as one line, "Pull request #128 of acme/app: checks failed",
  from a new `pull_request` event kind. `PULL_REQUEST_WAKE_EVENTS` in
  `@oppenheimer/shared` is the one list a session's agent and a bot are woken
  by.

- cfa236a: A bot can ask its owner questions. `ask_user` puts up to four questions,
  each with two to four likely answers, on a card and ends the turn. The card
  is its own `bot_question` row, beside approvals rather than a kind of one:
  `GET /v1/bots/:id/question` reads the waiting card, and
  `POST /v1/bots/:id/questions/:questionId/answer` and `/dismiss` decide it
  (`BOTS_035` to `BOTS_037`). A bot has one card up at a time of either kind.
  The tool is offered only on turns a person is waiting on (`attendedOnly`).
  The bot's next turn, of origin `question`, is told each answer fenced as
  data, and the chat draws a `question` event with each answer under the
  line. The console answers with `ChatQuestionPicker`, the session question
  picker moved into the platform kit, whose keys moved to
  `common.chat.question`.
- 434deea: Catch up fast. Every bot has a second built-in skill, `recap`: run `/recap`, or `/recap <topic>`, or ask "where are we?", and it reads your sessions, pull requests, plan and the chat, then answers with where things stand, what waits on you and the next move. A Claude Code session does the same when you ask it to recall or catch you up, from the note the runner writes beside its checkout.
- 9ccced3: A bot can run one program on a paired host. `run_command` is a new tool
  that asks first under Approve for me. It sends `host.exec` over the runner
  link and reads back `host.exec.result`: the exit code, and stdout and
  stderr kept to their last 32 KB each. The new `host.exec` capability gates
  it. The program runs from argv with no shell, in the bot's own folder under
  the host's workspaces (`bots/<bot id>`), for at most 120 s.

  The host decides what may run. `runner exec mode off|allowlist|full` and
  `runner exec allow|deny <program>` write `~/.oppenheimer/exec.json`. The
  runner reads that file on every call, refuses it if another account can
  write it, and starts with the mode off. A refused call is `command.failed`
  with `EXEC_001` to `EXEC_005`.

  `execx.Spec` gains `Output: Separate`, which keeps stdout and stderr apart,
  and `Limit`, which keeps only the last bytes of each stream.

- 6568fab: `/schedule`, the fourth built-in command for bots:
  the bot saves a routine from the
  person's words, what to do and when.

  - `@oppenheimer/shared`: `schedule` joins `BOT_BUILT_IN_COMMANDS`;
    `botScheduleCommandOf` reads `/schedule <request>` and `/schedule` alone.
  - `@oppenheimer/api`: the turn of `/schedule <request>` tells the bot to save
    the routine with `update_routine`, pointing a request for minutes at
    `/loop`; in that turn a `create` raises no card (`routineCallAsks`), read
    from the command the turn ran (`BotToolCallContext.ranCommand`).
    `/schedule` alone is refused as a message.
  - `@oppenheimer/web`: `/schedule` in the `/` menu; `/schedule` alone opens
    the bot's Routines tab.
  - `@oppenheimer/translations`: `bots.chat.slash.builtIn.schedule`.

- a7c8731: Bots get `search_sessions`: a full-text search over every session of the workspace, on any host and closed ones included, by the words of its name and its log (tasks and follow-ups, the agent's results, notes, questions and failures), with web-search syntax and `host_id`, `project_id` and `since` filters. Each session shows its best two matches, sessions best first. The agents' transcripts on the hosts are not searched. A migration adds `work_session_event_search_vector` and two GIN indexes (`IDX_work_session_event_search`, `IDX_work_session_name_search`). The `recap` skill searches its topic with it, and the user guide's Bots page says so. Its description says to pass the id of a project or host the person names, and `show_session`'s description and result say its button adds to the answer and is never the answer.
- c4b0995: A bot starts a session the way the person asks for it: `start_session` takes
  the composer's whole foot row and branch (`model` by catalog id or name, such
  as "Opus 5.5", `effort`, `permission`, `base_branch`), refuses a choice the
  agent does not take with the ones it does, and names each choice on the Needs
  input card. An eval holds it (`scripts/evals/bot-session-launch/`).
- fd25057: A bot in WhatsApp or Telegram can give the person a session's link: `show_session` and `start_session` answer a channel turn with the session's console address to write, since a channel draws no Open session button, and `get_session` lists the link for every turn.
- 9387864: A bot can give the person the Open session button for any session with `show_session`, not only one it started.
- f82be04: A bot's skills are curated while it is idle: once a day, its own unused skills are archived and duplicates merged, never deleted. Settings → Skills pins a skill to keep it out, and lists archived ones with Restore.
- 147ff65: A bot's skills are reviewed after a turn with real work: its own model, off the conversation, fixes the skill it followed, extends one or saves one, never the person's. The spend shows in the usage card as "skill review".
- be941d8: Skills for bots, run as slash commands.

  - `@oppenheimer/shared`: `botSkillSchema`, `updateBotSkillSchema`, the name
    rules and `parseBotSlashCommand` (`/<name> args` and `/skill <name> args`).
  - `@oppenheimer/api`: the `bot_skill` table and `/v1/bots/:id/skills`
    (list, create, update, delete; `BOTS_038` to `BOTS_040`); the bot's
    `use_skill`, `save_skill` and `delete_skill` tools; the prompt's "Your
    skills" list; and a message opening with `/<name>` runs that skill.
  - `@oppenheimer/api-client`: the skills operations.
  - `@oppenheimer/frontend-consumer`: `BotSkillEntity` and its hooks.
  - `@oppenheimer/web`: Settings → Skills, and the composer's `/` menu.
  - `@oppenheimer/translations`: their copy, English and Spanish.

- 00f0125: Bots: `start_cloud_session` starts a Claude Code cloud session from a
  project's repository through the sessions' own create with `cloud`, so the
  host's runner runs `claude --cloud <task>` as it does for the console and for
  automations. It asks first under Approve for me, as `start_session` does,
  waits for the host to report the session and answers with its claude.ai URL.
  `get_session` now shows a cloud session's URL.
- e7e56f8: Bots: `start_cloud_sessions` starts 2 to 10 cloud sessions on one approval
  card. Every entry is checked before the card; on a yes the starts run side by
  side, all at once, and the answer has one line per session with its link.
  The Claude engine now serves a bot's read-only tools with MCP's
  `readOnlyHint`, so Claude Code may run a turn's lookups at once.
- 929db14: A bot's call that a system's rate limit stopped is drawn as a wait, not a
  failure.

  - `@oppenheimer/api`: a tool step keeps the limit its call ended on
    (`rateLimit: { system, resetAt }` on the stored step and on
    `BotToolStepResponseDto`); null when none stopped it.
  - `@oppenheimer/api-client`: `BotToolStepRateLimitResponseDto`, and
    `rateLimit` on `BotToolStepResponseDto`.
  - `@oppenheimer/frontend-consumer`: `BotToolStep.rateLimit`, with `resetAt`
    as a `Date`.
  - `@oppenheimer/web`: the chat's trace draws a limited step with a clock and
    "Gmail limit · until 10:02" in the line's colour instead of the red
    "failed", and a group of calls does not count it as failed; an exported
    chat marks it the same way.
  - `@oppenheimer/translations`: `bots.chat.activity.stepLimited`.

- 4faf606: A bot's chat shows the subagents of a running `delegate` call as they work.
  The bot's stream sends a `subagents` frame (each child's task, state, the
  tools it has called, its start and duration) each time one moves, keyed by
  the call's id, which the engines now hand each tool call
  (`BotEngineToolCall`). The console hangs a line per child under "Running 3
  subagents", with its clock or how it ended and a fold listing its tools,
  until the stored step replaces them. `useBotLiveText` is now `useBotLive`,
  returning `{ text, subagents }`.
- 9a541c0: A Claude subscription's token (`claude setup-token`) saved as the Anthropic key runs a bot's Claude Code turns on the subscription, in the API and on its host.
- 4fb1e39: The bot's composer suggests your next message once the bot has answered, greyed out in the empty box, and Tab writes it in (as Claude Code does). The bot's own model makes the guess (`GET /v1/bots/:id/suggestion`), kept once per message it answers, and its spend shows in `/usage` as suggested replies.
- 3d54930: A bot can watch what a session's terminal prints. `watch_session` takes a
  `pattern`, which the runner matches line by line on the host (new
  `session.watch` / `session.unwatch` commands and the `terminal.matched`
  event, which carries only a count). The match wakes the bot once per new
  count, and the chat shows "Session “X” printed 3 lines matching “FAIL”". A
  wake for a task that ended says when its pattern never matched. Two more
  tools land with it. `wait_for_session` waits up to 120 s inside a turn.
  `read_session` takes `after_seq`, which `send_to_session` and
  `answer_session` now hand back, so a bot reads only what followed its own
  input. A watch sent again on a hello carries its last count, so a runner
  that restarted counts on from it. New errors are `SESSIONS_042` (invalid pattern), `SESSIONS_043`
  (10 patterns per session) and the runner's `INVALID_PATTERN`.
- 1ec5796: A bot's tools that did one thing two ways are one, each named for its area: `sessions_start` (cloud by default, `where: host` for a host, `task_id` to link a plan task), `sessions_list` (a `query` searches), `sessions_read` (`from: transcript | log`), `mail_send` (`draft_id` sends a draft) and `plan_watch` / `plan_unwatch` (`scope: project | milestone`). Settings, grants, waiting cards and the ledger stored under the old names keep working, and the chat words a bot's area-first tools verb first.
- 5017b95: A bot's `trash_mail` can run on its own once the owner allows it. It still
  asks under every preset, Full access included, but its card now offers
  Always allow and Settings → Permissions offers Allow; either makes it
  standing until Default hands it back. The sends (`send_mail`, `send_draft`,
  `schedule_mail`) still ask every time and cannot be allowed.
- bc50dc8: Bots keep two memories, named in their prompt: their own and the general memory about the person. `remember` takes `memory: "yours" | "general"` instead of `about`, and one rule picks between them: general only for what a bot with a different job would need, so a bot's projects, folders and settings no longer reach every other bot.
- b27a4fd: A bot can update a host's runner. The new `update_host_runner` tool sends
  the console's Update runner (`hosts:write`, asks first under Approve for
  me), `list_hosts` shows each host's runner version, and the answers that
  meet a runner too old (a session's transcript, a shared file's preview, a
  terminal watch) point the bot at the tool instead of telling it to ask the
  person.
- 8fc6c25: `/usage`, the second built-in command for bots: a card of what the chat has
  spent, in tokens.

  - `@oppenheimer/backend-agents`: the `usage` event carries `cacheReadTokens`
    and `cacheWriteTokens` (Anthropic's cache reads and writes, the Responses
    API's cached tokens), part of `inputTokens`; `BotEngine.completeWithUsage`
    answers a completion's text with what it spent.
  - `@oppenheimer/api`: a turn keeps its cache reads and writes; the calls a
    bot makes outside its turns (goal reviews, summaries, rule reviews) are
    recorded in `bot_model_call` (`AddBotUsage`) by `BotCompletionResolver`;
    `GET /bots/:id/usage` sums a chat's turns by model and its other calls by
    purpose; clearing the chat clears both. `/usage` is refused as a message.
  - `@oppenheimer/shared`: `usage` joins `BOT_BUILT_IN_COMMANDS` (a reserved
    skill name); `isBotConsoleCommand`; the `BotUsage` types and
    `BOT_MODEL_CALL_PURPOSES`.
  - `@oppenheimer/frontend-consumer`: `useSuspenseBotUsage`.
  - `@oppenheimer/frontend-web`: `formatTokens` is exported.
  - `@oppenheimer/web`: `/usage` in the `/` menu puts the usage card in the
    chat, below its last message: three lines of turns, time at work, tokens,
    cache hit rate, the tokens' split, each model's share and the calls
    outside its turns, with Copy and Close.
  - `@oppenheimer/translations`: `bots.chat.usage.*` and
    `bots.chat.slash.builtIn.usage`.
  - `@oppenheimer/api-client`: `findBotUsage`.

- 39dbe36: Bots, the Needs input card.

  - `@oppenheimer/shared`: `BOT_APPROVAL_STATUSES`, `decideBotApprovalSchema`,
    `findBotApprovalsSchema`, the `event` message role and the `approval`
    stream event.
  - `@oppenheimer/api`: `bot_approval`; under Approve for me an asking tool's
    call becomes a pending approval (one per bot) instead of running;
    `GET /v1/bots/:id/approvals` and
    `POST /v1/bots/:id/approvals/:approvalId/decision`, which runs the stored
    call as the owner on a yes and queues a turn opened by an `event` message
    either way; a new message expires the card. Errors `BOTS_015`, `BOTS_016`.
  - `@oppenheimer/api-client`: the approval operations.
  - `@oppenheimer/frontend-consumer`: approvals on the bots repository and their
    hooks.
  - `@oppenheimer/web`: the Needs input card above the composer, and the event
    line in the transcript.
  - `@oppenheimer/translations`: the card's copy and `errors.byCode.BOTS_015`–`BOTS_016`.

- f46ca03: A bot can be asked on GitHub. The workspace owner's `@oppenheimer <bot>`
  in a pull request or issue comment or review, or the label `bot:<bot>`,
  queues a background turn of that bot (origin `github`) with what was
  written as untrusted data, and the turn's last words are posted back there
  as one comment by the GitHub App (`AddAppIssueCommentCommand`), which wakes
  nothing of ours. Anyone else's mention or label does nothing. The bot's
  chat shows a `github_ask` line linking to the ask. Comment events now carry
  `isPullRequest`, and the workspace lookup answers a workspace's owner.
- 12f7243: Artifacts: a bot publishes a page (HTML or Markdown) to the workspace with
  `publish_artifact`, read from a new rail item. HTML runs only in the
  sandboxed visuals frame with the network closed. A page is shared by a
  public link anyone can open, made from the page's Share or by a bot on the
  person's yes.
- d2ff254: Bots' prompts are sorted by capability, and a capability's how-to that only
  some turns need is a built-in skill in the Agent Skills format, read when the
  work comes up: `watch-inbox`, `use-a-computer` and `use-a-browser`. Their
  names are reserved.

  A bot's tools may wait: the Claude engine defers a capability's tools behind
  Claude Code's tool search on Anthropic's own API once their definitions pass
  about 5,000 tokens together (`BotEngineTool.deferrable`,
  `DEFER_TOOLS_ABOVE_CHARS`). A turn that cannot read skills gets the
  capabilities' skills in its prompt in full.

- f1419bc: Asked for several effects or all of them, a bot plays them with one `play_effects` call, one after another in a single turn, each at most once. The console plays every effect one at a time through a bounded queue that stops when the chat closes and starts nothing under reduced motion. The unasked `play_effect` keeps its two-a-turn cap.
- bd4e1af: Bots can play effects over their chat: a `play_effect` tool names one of confetti, fireworks, bombs, balloons, hearts, snow, stars, rain, rocket, money, trophy, matrix or love, and the console draws it over the screen once as the call lands. History never replays, nothing plays under reduced motion, and a turn plays at most two.
- 201ee3a: A bot's chat queues what you write while it works and shows the room it has
  left. Each waiting message sits over the composer with Remove, Edit and Send
  now. The engines report the context of a turn's last answer (with the
  model's window on the Claude engine) and, on a ChatGPT sign-in, the plan's
  5-hour and weekly windows from the Codex usage headers; each turn keeps them
  (`contextTokens`, `contextWindow`, `planLimits`) and the composer's meter,
  now the platform kit's `ChatUsage` shared with the session chat, reads the
  newest.
- 502a40c: Bots, slice 2: a bot answers.

  - `@oppenheimer/shared`: the provider catalog (`BOT_PROVIDERS`,
    `BOT_PROVIDER_CATALOG`), the provider key schema, the turn and message
    vocabulary (`BOT_TURN_STATUSES`, `BOT_MESSAGE_ROLES`, `sendBotMessageSchema`,
    `BotStreamEvent`) and the `bot-turns` queue.
  - `@oppenheimer/api`: a workspace's model provider keys, sealed under
    `BOTS_PROVIDER_KEY` (`/v1/model-providers`); a bot's provider; turns and
    messages (`bot_turn`, `bot_message`), `POST /v1/bots/:id/messages`, Stop,
    `GET /v1/bots/:id/conversation` and the `GET /v1/bots/:id/stream` SSE; the
    `bot-turns` worker running each turn on `@oppenheimer/backend-agents`, one
    per bot at a time. Errors `BOTS_011`–`BOTS_014`.
  - `@oppenheimer/api-client`: the provider and chat operations.
  - `@oppenheimer/translations`: `errors.byCode.BOTS_011`–`BOTS_014`.

- ac929fa: Bots on a ChatGPT subscription: a fourth
  provider, `chatgpt`, signed in rather than given a key, the way OpenClaw and the
  Codex CLI do it.

  - Settings → Model providers has a ChatGPT row with Connect ChatGPT: OpenAI's
    device code flow, a one-time code typed on OpenAI's page, polled until the
    person approves it (`POST /v1/model-providers/chatgpt/login` and
    `…/login/poll`). The sign-in's tokens are sealed like a key.
  - `ChatgptBotEngine`, the OpenAI engine with ChatGPT's Codex backend as its
    endpoint: the account header, `store: false` and encrypted reasoning.
  - The worker refreshes the token before a turn when it is about to lapse, one
    refresh per workspace at a time, written only over the tokens it read; a
    refresh ChatGPT refuses removes the sign-in.
  - New problems `BOTS_017`–`BOTS_021`; `PUT /model-providers/chatgpt` answers
    `BOTS_017`.

- 8deebf8: Bots, `create_bot`.

  - `@oppenheimer/api`: the `create_bot` tool, which asks under Approve for me.
    It dispatches the console's create command as the owner, with the name,
    description, soul, instructions, provider, model, effort, permission and
    group; the provider and model default to the creator's, a provider with no
    workspace key is refused, and the permission is never looser than the
    creator's. `bot."createdByBotId"` marks the creator, and `bot."idempotencyKey"`
    makes a retried or racing creation make one bot.
  - `@oppenheimer/api-client`: `createdByBotId` on the bot.

- 5dfebed: Bots dream: an offline pass of the bot's own model tidies the memory it wrote (from Managed Agents' dreams).

  - After a turn, once the bot keeps 8 facts of its own and has written 10 since its last dream (at most daily, only while "Learn automatically" is on), a `bot-dreams` job merges duplicates, drops what is stale or contradicted, rewrites each fact as one clear sentence and adds at most five the conversation shows will matter, checked against the conversation summary and the newest messages.
  - Only the bot's own facts are rewritten; what the person wrote and what other bots share stay as they are. A merged log fact keeps its day.
  - The write is refused when the memory changed since the dream read it, and an answer that keeps too little or would overfill the memory is not used.
  - Each dream is a line in the chat. Settings → Memory shows the last one, with **Tidy now** (`POST /bots/:id/memory/dream`) and **Undo** (`POST /bots/:id/memory/dream/undo`, `BOTS_041` when there is nothing to undo), which puts the old facts back and keeps what the bot saved since.
  - `/usage` counts a dream's spend as `dream`.

- 44a5cb2: Bots follow every session task they set going or choose to watch: `answer_session` follows the task it unblocked, a watched running task gets the hand-off's regular looks, `watch_session` takes `check_in_minutes` for one more look at a time the bot names, and the prompt tells a bot never to promise to come back to something nothing will wake it for.

  A session read by id or in a list now carries its latest turn, so a bot following a session is woken when its task ends and its looks see the task: until now every such wake found no task and was skipped.

- 39d9703: Bots: what Grok Bot's harness does that ours did not (`research/lessons-from-grok-bot.md` §9, rows 1–5).

  - A long tool answer keeps its end as well as its start, and says how much of the middle it cut.
  - A turn is told how full its context was when the last one ended.
  - A reply commits to something, and asking again for work under way reports where it stands.
  - A failed turn records what kind of failure it was (`bot_turn.failure`); the chat says whether sending it again can help, offers Retry only when it can, and points a refused key at Model providers.
  - `search_chat` searches a bot's own past messages, including what only its summary holds.
  - The live line says when the turn waits on a provider that refused a call, and an ended turn says how long it worked.

- 59809f9: Bots read images (issue #426).

  - `@oppenheimer/shared`: `BOT_IMAGE_MIME_TYPES`, `BOT_IMAGE_MAX_BYTES`,
    `BOT_MESSAGE_IMAGES_MAX`, `BotAttachment`, `botTakesImages` and the
    provider catalog's `images`; `sendBotMessageSchema` takes `attachmentIds`
    and a message of images alone; the `bot-attachment-retention` queue.
  - `@oppenheimer/api`: `POST /v1/bots/:id/attachments` (an image judged by its
    bytes) and `GET /v1/bots/:id/attachments/:attachmentId/content`; a message
    claims its images in the send's transaction and carries them in the chat;
    a turn sends its own message's images to the engine; the `bot_attachment`
    table and a daily sweep of images no message carries. Errors
    `BOTS_024`–`BOTS_028`.
  - `@oppenheimer/backend-agents`: `BotTurnRequest.images`, sent as image
    blocks to the Claude engine and `input_image` parts to the OpenAI one.
  - `@oppenheimer/backend-storage`: `StorageService.download`.
  - `@oppenheimer/api-client`: the upload and read operations.
  - `@oppenheimer/frontend-consumer`: `useUploadBotImage`, `useBotImage`, and
    a message's `attachments`.
  - `@oppenheimer/design-system-web`: `ChatImage` and `ChatImageRemove`;
    `ChatComposer` takes `onAttach`, `attachments` and `allowEmpty`;
    `ChatUserMessage` with no words draws its attachments alone.
  - `@oppenheimer/web`: the bot composer picks, pastes and takes dropped
    images, and the chat draws them above your message.
  - `@oppenheimer/translations`: `bots.chat.images.*` and
    `errors.byCode.BOTS_024`–`BOTS_028`.

- 060dabb: Bots in the console's sections.

  - `@oppenheimer/shared`: `BOT_SECTIONS` (`sessions`, `automations`, `plan`,
    `pulls`), and `sections` on the create and update bot inputs.
  - `@oppenheimer/api`: `bot."sections"`, the set of sections whose sidebar lists
    the bot, empty by default; `POST /v1/bots` and `PATCH /v1/bots/:id` take it,
    and `update_profile` lets a bot place itself.
  - `@oppenheimer/api-client`: `sections` on the bot.
  - `@oppenheimer/frontend-consumer`: `BotEntity.sections`,
    `useSuspenseSectionBots`, and `useCreateBot` taking the sections.
  - `@oppenheimer/web`: a Bots heading in Sessions, Automations, Plan and Pull
    requests, whose plus makes a bot there; a bot's chat inside Pull requests at
    `/pulls/bots/$botId`; Shows in on a bot's Profile.

- a23f236: Every bot knows Oppenheimer from its own guide, the way Claude Code reads its own docs.

  - The docs site has a user guide, "Using Oppenheimer": eleven pages on hosts, sessions, projects and tasks, bots, routines and watches, automations, the inbox, GitHub, the CLI and MCP, and a FAQ.
  - `pnpm generate:guide` bundles those pages into `@oppenheimer/shared/guide`, so the API ships the guide of its own version; `check:guide` fails when the two differ.
  - Every bot has a built-in `oppenheimer` skill and the `read_oppenheimer_docs` tool: before it answers a question about Oppenheimer or what it can do, it reads the index and the pages it needs, answers from them, and says so when the guide does not cover it. The name `oppenheimer` is reserved for skills.
  - With `DOCS_URL` set, a page the bot read carries its address on the docs site, and the bot links it.
  - The docs build writes `/llms.txt` and each page as `/guide/<id>.md`, for agents outside Oppenheimer.
  - A skill name reserved after a skill was saved under it no longer stops that skill from loading.

- e0047a2: Bots save and fix their own skills, from Hermes Agent's learning loop.

  - `@oppenheimer/api`: the prompt says when to save a skill unasked; a turn
    someone waits on that has run 6 tool calls with no skill used or saved is
    reminded once, in an `<oppenheimer_reminder>` line the prompt announces
    and a tool's output cannot forge; `use_skill` says whether the bot or the
    person wrote the skill last; a new `patch_skill` tool replaces one exact
    passage of a skill. `save_skill` and `patch_skill` change a skill the person wrote only
    when they asked, and never one of Oppenheimer's own.
  - `@oppenheimer/shared`: the guide bundle, with the new "Bot skills and
    commands" page.

- 6ebb515: A bot that can read Gmail and save routines offers, once, when the person
  talks about email, to watch their inbox: a routine with a Gmail trigger per
  account whose runs say only what needs them, with a link to the mail, and
  stay quiet for the rest.
- f09b6b3: Bots: a session a bot starts is one click away in its chat.

  - `@oppenheimer/backend-agents`: a tool's result may carry `data`, what the
    call made, which the model never reads; `tool.finished` hands it back. The
    Claude engine matches it to its call by Claude Code's `claudecode/toolUseId`,
    the OpenAI engine by the SDK's call id.
  - `@oppenheimer/shared`: `sessionId` on `BotMessageEvent`.
  - `@oppenheimer/api`: `start_session` says which session it started as data,
    not only in words. The tool step keeps it (`sessionId` on a step), and an
    approved call keeps it on the approval (`bot_approval."sessionId"`, migration
    `AddBotApprovalSession`) and on the event that reports the yes.
  - `@oppenheimer/api-client`: `sessionId` on `BotToolStepResponseDto` and
    `BotMessageEventResponseDto`.
  - `@oppenheimer/frontend-consumer`: `sessionId` on `BotToolStep`.
  - `@oppenheimer/design-system-web`: an `action` slot on `TraceStep` (at the
    end of the line, outside the fold's trigger) and on `TranscriptDivider`
    (after the label).
  - `@oppenheimer/web-showcase`: both slots in the chat demos.
  - `@oppenheimer/web`: a small Open session button, opening the session in a
    new tab, on the step of the call that started it and on the approval line.
  - `@oppenheimer/translations`: `bots.chat.openSession`.

- 3dbe5f1: A bot's Settings → Permissions: each tool Allow, Ask or Off over the preset, the standing grants a yes left, and plain-language rules. A Needs input card can say yes past its call, for the repository, project or session it acts on or for the tool (merging stays per call), says when the call sends something out of Oppenheimer, and shows the call as it will run. Before an asking call a rule could change, a reviewer on the bot's own model reads the rules: an ask rule wins, an allow rule lets the call run and its line says which, and a review that cannot say asks.
- 241c59a: Bots are proactive by default, as OpenClaw's are. "How a turn goes" tells a
  bot that a failed step is not the end of the request: it works out why and
  tries the next reasonable route within its permissions (another online host,
  another query or source, another approach) before it reports a blocker,
  never the same thing the same way twice and never around a person's "no",
  and that work still under way is followed, not started again elsewhere,
  and that saying what it is about to do is not a result. "Working on code
  through sessions" starts on another online host when a host the bot chose
  cannot run the agent (offline, or `list_hosts` shows it cannot), never
  instead of a host the person named. When a session the bot started on a host it chose fails in a way that
  looks like the host's (the agent not signed in or not installed, the
  checkout missing), the `failed` wake has it offer to run the task it wrote on
  another online host with the agent and start it on the person's yes, since
  only the session's own words say why it failed; a watched session, or a task
  that fails on its own merits, is still reported, not retried.
- 24ca7aa: Bots react on Slack and WhatsApp: the `react` tool, which refused outside the console chat, now puts the bot's chosen emoji on the owner's message that opened its turn, on Slack as the bot's app (by Slack's name for it; 👀 stays the working sign) and on WhatsApp as the number, over the new `whatsapp.react` frame (capability `whatsapp.react`), spending the host's send budget. It asks nothing, as the reply in that chat does, and is kept in the console only once the channel took it. Telegram still takes none.
- 1b983b5: A stopped session comes back without anyone opening it: bots get `restart_session` (a stopped session on a host only; `send_to_session` on a stopped one is refused with the way back), `opp sessions restart <id>` and the MCP server's `restart_session` call the API's restart.
- 629ea1d: A bot's work has no fixed length: a turn has no step or time limit, a goal
  no limit of continuations, and what stops one that goes wrong is
  compaction, a guard or a pause (`product/research/lessons-from-long-running-agents.md`).

  - `@oppenheimer/backend-agents`: `maxSteps` absent means no limit (it was
    25). Every engine compacts mid-turn past `compactionThreshold` (70% of
    `min(contextWindow, 128,000)`): Claude Code through its own settings, the
    OpenAI engines through `TurnCompactor` on the Agents SDK's
    `callModelInputFilter`. New request fields `contextWindow` and
    `compaction`; a new `compacted` event. `ToolLoopGuard` runs in `runTool`
    on every turn: an identical call that failed 3 times in a row, or that
    answered the same thing 10 times, is refused, its data carrying
    `LOOP_GUARD_DATA_KEY`.
  - `@oppenheimer/shared`: `BOT_TURN_IDLE_LIMIT_MS`; turn failures `stalled`
    and `loop`; `BOT_GOAL_PAUSE_REASONS`, `BOT_GOAL_IDLE_TURNS`,
    `BOT_GOAL_TOKEN_BUDGET_MIN`; goal activities `paused` and `resumed`;
    `BotGoal.limit` nullable, with `tokensUsed`, `tokenBudget` and `paused`;
    `/goal resume`. `BOT_GOAL_CONTINUATIONS_*` are gone.
  - `@oppenheimer/api`: no `BOT_TURN_MAX_STEPS` or `BOT_TURN_TIME_LIMIT_MS`;
    a turn fails `stalled` after 5 minutes of a silent model while no tool
    runs, and `loop` after 5 refused calls. Goals have no limit, the reviewer
    checks the bot's `end_goal` claim only, and a goal pauses (blocked, a
    provider limit, 3 turns with no tool, a spent budget, a failed or stopped
    turn) instead of ending. `POST /v1/bots/:id/goal/resume`. Migration
    `UnboundBotGoalsAndTurns`.
  - `@oppenheimer/api-client`: `resumeBotGoal`, `BotGoalPausedResponseDto`,
    and the goal's new fields.
  - `@oppenheimer/frontend-consumer`: `useResumeBotGoal`.
  - `@oppenheimer/web`: the goal banner says why a goal paused, with Resume;
    goal lines for `paused` and `resumed`; `/goal resume`.
  - `@oppenheimer/translations`: failure copy for `stalled` and `loop`; the
    goal's pause reasons, Resume and its lines.

- bc448db: Bots save what they learn as they go, in Grok Bot's shape (`research/lessons-from-grok-bot.md` §10).

  - A bot's save is a dated `log` fact unless it names `profile`, which is kept for standing instructions and who the person is.
  - The system prompt carries the newest profile facts (4,000 characters); the turn context carries the newest log entries (2,000, each under its day) and how many older facts are left to `recall`, so a save does not change the cached prompt.
  - "How a turn goes" asks a bot that can `remember` to save what it learned in the turn, without asking; `remember` no longer asks for a `recall` first.
  - A bot keeps up to 500 facts. When its own save finds memory full, its oldest log fact makes room; a fact added by hand is still refused (`BOTS_009`).
  - A fact the bot saved names the bot as its source, not the person.

- 581c202: Bot settings polish.

  - `@oppenheimer/api`: `GET /bots/:id/conversation/export` streams the whole
    chat as NDJSON, one message per line, a page at a time; `DELETE /bots/:id/conversation` clears it (turns,
    messages, cards, summary, sidebar line) in one transaction, refused with
    `BOTS_022` while a turn is queued or running; the conversation read
    carries `messageCount`.
  - `@oppenheimer/api-client`: `exportBotConversation`, `clearBotConversation`,
    `messageCount`.
  - `@oppenheimer/frontend-consumer`: `useSuspenseBotHistory`,
    `useExportBotConversation` (reads the NDJSON stream a line at a time),
    `useClearBotConversation`.
  - `@oppenheimer/backend-core`: `ndjsonLines` and `NDJSON_CONTENT_TYPE`.
  - `@oppenheimer/frontend-web`: `SettingsFormSaveRow`, the dirty / pending /
    saved foot of a settings form.
  - `@oppenheimer/design-system-web`: `SettingsListRow`'s `kind` tag never wraps;
    the meta beside it does.
  - `@oppenheimer/translations`: Home host, chat history, `BOTS_022`, and the
    shorter ChatGPT sign-in chip.

- 6dd3dc7: Bots can show visuals: a `show_visual` tool draws a titled card of typed blocks (figures, charts, a table, a checklist, progress and more) in the bot's chat, where the call was made, and keeps it there with the tool calls hidden. A spec that is not a visual is refused with the path of each fault, so the bot fixes it; a turn draws at most six.
- 6af341b: Bots, slice 1: a bot without a runtime.

  - `@oppenheimer/shared`: `bot.schema.ts` (create and edit a bot and a group,
    save a document over a base revision, a memory fact, the revisions query)
    with `BOT_AVATAR_COLORS`, `BOT_DOCUMENT_NAMES`, the bounds and the default
    soul; the `Bot` subject, the owner's rule on it, the `bots:read` /
    `bots:write` scopes and the bot endpoints in `ENDPOINT_POLICIES`.
  - `@oppenheimer/api`: the `bots` module and its migration: `bot`,
    `bot_group`, `bot_document`, `bot_document_revision` and
    `bot_memory_fact`, with `/v1/bots`, `/v1/bot-groups`, a bot's documents and
    revisions (save over a base revision, revert as a new revision) and its
    memory. Errors `BOTS_001`–`BOTS_010`.
  - `@oppenheimer/api-client`: the bot operations.
  - `@oppenheimer/translations`: `errors.byCode.BOTS_*`.

- 73ebf15: A bot on Auto effort runs at medium on a model whose own default is lower (GPT-6.2 Sol's is low), records that on the turn, and shows it on the effort chip and in `get_self`; and "How a turn goes" tells a bot to do what was asked and nothing more.
- ad1c673: Bots have the sessions' three approval levels. Ask for approval is what Approve for me was, and existing bots move to it unchanged. Approve for me is now an auto mode: a reviewer on the bot's own model reads each call that would ask, against the owner's own messages and instructions, never the bot's text or what its tools read. It lets what the owner asked for run, leaves the rest on the card, and asks when the review fails. Full access skips every card: the owner's own Ask, an ask rule and sending mail still wait for a yes.
- 842f76a: Bots unblock the sessions they follow: a session waiting on a question or a permission is answered with `answer_session` instead of the person being sent to the session, and letting a destructive dialog through (a recursive delete, a forced push, `sudo`) always goes to the person on a card of its own.
- 33eb766: Bots, `update_bot`: a bot changes the
  settings of one or more of the person's bots in one call (provider, model,
  effort, permission, group, name, description, colour, learning). It asks under
  Approve for me, needs a workspace key for a new provider, refuses a model the
  provider does not offer, and never gives a bot looser permissions than the
  caller's. `list_bots` and `get_bot` now name each bot's group, so a bot can
  pick "the web team" by its group.
- 3ec2aec: Bots can read the weather forecast for any place with `weather_forecast({
location, start, end })`: for Spain AEMET's official forecast and warnings,
  elsewhere MET Norway's model forecast with the place found by Open-Meteo's
  geocoding. It resolves the place (asking when a name is several), reads the
  window on the place's own clock, and gives
  each value with the interval it is for: the temperature at its hour,
  precipitation and the strongest gust from that hour to the next, the chance of
  precipitation for the provider's whole period. AEMET's Meteoalerta warnings for the
  province come apart from the forecast (outside Spain none is connected yet,
  said as such), with zone, level and exact validity. A
  value a provider did not give is unavailable, never zero; a window past the
  forecast's coverage, a forecast over twelve hours old and warnings that could
  not be read are said as such, never as a forecast or as "no warnings". A provider
  limiting the calls is `BOTS_053`, which the bot reads as a wait.
- fcb29f7: A bot's sidebar row reads as a session's. Waiting on you (an approval or questions pending, or a failed turn since you last read the chat) is the amber dot; working (a turn queued or running) shimmers the name; a message you have not read, or the row's own Mark as unread, is the blue dot. `GET /v1/bot-activity` lists the bots working and waiting on you; `POST /v1/bots/:id/acknowledge` reads a bot's chat (`bot."acknowledgedAt"`, added by a migration and backfilled to each bot's last message), and each bot carries `unread`. A turn queued or ended raises `BotTurnChangedDomainEvent`, sent on the workspace stream as `botTurn.changed { id, botId }`. `BotItem` takes `working` for the shimmer apart from `live`, its green dot.
- 0044013: A Google event that is a video meeting can be joined from Plan's calendar: its dialog offers Join meeting, opening the event's Meet link, the video link a Zoom or Teams add-on attached, a location that is itself an `https:` address, or a Zoom, Meet, Teams or Webex join link pasted in the location or the description. Calendar events carry it as `meetingUrl`, null when there is none.
- 3fa0d66: On Telegram and WhatsApp, a bot answers first, works, then comes back with the result. In the owner's own chat, what the bot writes before a tool call is sent as the call begins ("On it, checking your sessions"), a message written while it works reaches the running turn at its next tool call so the bot can answer it in a line and carry on, and the turn's end sends only what came after its last call. No runner release is needed.
- 5394ae9: Six more chat effects a bot can play over the screen: `jedi` (a lightsaber duel), `ironman`, `ninja`, `dragon`, `wizard` and `chef`.
- e72f2cd: The screenshots an agent read are in the step that read them, and a Claude
  Code session's host sends one only when the step is opened. Its chat used to
  carry a preview of every image, which made scrolling up through a session full
  of screenshots slow. An entry now names each image by where it is in the
  transcript, the console asks for it (`chat.image` on the attach socket,
  `attachment.chat.image` on the link, capability `attachment.chat.image`), a
  tile holds its place until it comes, and one that never does is asked again
  from its tile. An image pasted with a prompt stays on the message and is asked
  for as it scrolls into view. A runner without the capability still sends its
  previews in the entries.
- 8b529a9: A Claude Code session's chat is sent tail first. An attach sends the last 40
  turns, from the line that opens the first of them, and says where they
  start (`before`); scrolling to the top of the chat asks the host for the 40
  turns before that (`chat.older` on the attach socket, `attachment.chat.older`
  on the link, capability `attachment.chat.older`), shown with the spinner
  until the page has come. A reconnect's tail is checked against what the
  chat holds from where it starts, so older pages stay. Codex, Grok and
  OpenCode sessions still send their whole history, and so does any session
  whose console or control plane cannot ask for older turns: the browser says
  it can on the resize that starts the attach (`chatTail`), and the relay
  passes that on only to a runner that names the capability.
- c11f8a3: What a failing check came to is a record. `record_ci_findings` lets a bot file
  one finding per failing check on a pull request's head
  (`pull_request_ci_finding`): the cause, its relation to the change, a flake
  verdict, the action and how sure, with up to five pieces of evidence. A second
  look at a check on the same commit replaces the first. It is filed only for a
  check failing on the head GitHub shows (`PULLS_003`, `PULLS_004`). A pull
  request's checks now name each failing one with its result, log and summary;
  `get_pull_request` and the detail response (`checkCounts.failing`,
  `ciFindings`) carry them, and the console's Checks rail lists them with their
  findings.
- 8baff58: Sessions in Claude Code's cloud. New session's Where offers _Claude Code
  cloud_ on a host: that host's runner fetches the repository with a token
  sealed into the create, runs `claude --cloud <task>` in a scratch checkout,
  reports the cloud session's id and keeps nothing. The session's pane has no
  terminal: its state, _Open in claude.ai_ and `claude --teleport <id>`. Its
  state comes from the Chrome extension, which, connected with a personal token
  pinned to the workspace, posts what it sees on claude.ai to
  `POST /sessions/cloud-status`; the API records it for the sessions the
  workspace launched (`place: cloud`, `cloudSessionId`, runner capability
  `session.cloud`, errors `SESSIONS_037` and `SESS_008`).
- 8d5efcd: Opus 5.6 is the default for new sessions and for a bot that has not picked a model, and Opus 5.5 moves under "More models". The same holds in OpenCode, Pi and Oh My Pi; Pi and Oh My Pi now keep Opus 5.5, Sonnet 5.5 and Fable 5.1 under a "More models" of their own.
- 2bcf3fd: Opus 5.6 in the engine button for new sessions and in a bot's model button, at effort `medium` by default, with its price in the usage figures. OpenCode, Pi and Oh My Pi offer `anthropic/claude-opus-5-6`. The Claude Agent SDK moves to 0.3.355, the release line that knows the model's 1M context window, so a bot on it compacts where the other Claude models do.
- e32a96e: Sonnet 5.6 in the engine button for new sessions and in a bot's model button, at effort `medium` by default, with its price in the usage figures. It takes Sonnet 5.5's place, which moves under "More models". OpenCode, Pi and Oh My Pi offer `anthropic/claude-sonnet-5-6`; Pi and Oh My Pi list it in place of 5.5.
- 33cb1d8: Cloud sessions: a session can run in Cursor's cloud on the person's own
  Cursor key, chosen in New session's place picker.

  - `@oppenheimer/shared`: the `cloud` session place, `HOST_SESSION_PLACES`,
    `SESSION_AGENT_IDS`, `startCloudSessionSchema`, `CLOUD_AGENT_IDS` and the
    credential schemas, the `CloudAgent` subject and the `cloud-agents` scopes.
  - `@oppenheimer/api`: `POST /v1/sessions/cloud`; a cloud session is a
    `work_session` with no host and a `session_cloud_run`, its vendor status
    folded into its log and synced on read within Cursor's budget; host-only
    commands refuse it with `SESSIONS_036`. The `cloud-agents` module keeps the
    sealed key (`cloud_agent_credential`, `CLOUD_AGENTS_KEY`), the status, the
    models and repositories, and publishes `CLOUD_RUNS` to sessions.
  - `@oppenheimer/api-client`: `startCloudSession` and a session's `cloud`.
  - `@oppenheimer/frontend-consumer`: a session's `cloud`, `useStartCloudSession`,
    a `cloudSession` poll, the slimmed `cloudAgents` module.
  - `@oppenheimer/web`: Cloud in the place picker, Cursor in the agent picker,
    cloud rows in the sidebar that open Cursor, a cloud session's page, and
    Settings → Cloud agents.

- 55acf65: A reply typed in a Claude Code cloud session's chat wakes the session when
  it is idle.

  - `@oppenheimer/shared`: the link's `cloud.reply` and `cloud.replied`, the
    `session.cloud.reply` capability, the `cloud-reply-wakes` queue,
    `CLOUD_REPLY_WAKE_AFTER_SECONDS` and `CLOUD_REPLY_DELIVERIES`.
  - `@oppenheimer/runner`: names `session.cloud.reply` and answers
    `cloud.reply` with `claude -p <text> --cloud <id> --output-format json`
    on the host's own claude.ai sign-in: `SESS_020` when Claude Code refuses,
    `SESS_021` when it gives no answer in 45 seconds, `SESS_019` signed out.
  - `@oppenheimer/api`: every reply is kept with a wake staged for 15 seconds
    later; if the Stop hook has not taken it, an online host signed in to the
    account of the host that started the session sends it. The hook's take
    and the wake claim the same row, so a reply goes once
    (`session_cloud_reply."deliveredVia"`); one the host certainly did not
    send goes back to the hook.
  - `@oppenheimer/api-client`: a cloud chat reply's `deliveredVia`.
  - `@oppenheimer/frontend-consumer`: the cloud chat feed's `onWaiting`
    becomes `onPending`, with each reply marked `waiting` or `sent`; a reply a
    host sent reads as sent until the transcript has it.
  - `@oppenheimer/web`: the cloud chat's bar says a reply was sent rather than
    waiting.
  - `@oppenheimer/translations`: `sessions.cloudChat.sent`.

- 3230edb: Cloud sessions in tasks and automations. A task's Start session and an
  automation's runs pick where the session runs, as New session does: on a
  host, in Claude Code's cloud started from a host, or in Cursor's cloud on the
  person's key with no host (`AUTOMATION_PLACES`, each place's host and agent
  in `AUTOMATION_PLACE_RULES`). `POST /tasks/{id}/sessions/cloud` launches a
  task at a vendor beside `POST /tasks/{id}/sessions`; an
  automation's revision carries `place`, with `hostId` null at a vendor
  (migration `AddAutomationPlaces`). A run in the cloud holds no place on a
  host, and one whose owner has no key for the vendor pauses the automation as
  `cloud_key_missing`.
- 61f1092: Sessions in Codex's cloud, the way Claude Code's cloud works. New session's
  Cloud tab has a _Codex_ row beside _Claude Code_: a host that can starts the
  task with its own `codex cloud exec` on the repository's base branch, in the
  Codex environment named for the repository, and keeps nothing. Unlike
  Claude Code's cloud, the host also follows it: the runner reads
  `codex cloud list --json` once a minute while a task it started is
  unsettled and reports it as the session's state (working, done, failed). The
  pane offers _Open in ChatGPT_ and `codex apply <id>`. Runner capability
  `session.cloud.codex`; hosts say `startsCodexCloudSessions`; the runner's
  `SESS_009` carries the CLI's own words when it refuses; `SESSIONS_038` now
  names either vendor.
- 6eb8d65: Continue a Claude Code cloud session on a host. The cloud session's pane
  offers _Continue on a host_: pick a host and the console starts a worktree
  session there on the cloud session's repository whose agent runs
  `claude --teleport <id>`, then opens it. `POST /sessions` takes `teleport`
  (a cloud session id, with one checkout and no prompt); the launch keeps it
  (`launchTeleport`), so a re-sent create continues the same cloud session and
  a restart reopens it with `claude --continue`. The runner names the new
  capability `session.teleport`; a host whose runner does not is refused with
  `SESSIONS_048`. Claude Code names the teleported conversation itself, so the
  runner finds it as the newest transcript in the session's folder and keeps
  its name, which the chat view reads it by.
- ee06c2c: Credentials that outlive a session now need a verified email, and a password
  reset takes back API tokens, OAuth grants and browser sessions.

  - `@oppenheimer/api`: minting an API token, approving or exchanging an OAuth
    (MCP) grant, minting a host pairing token and issuing a routine's webhook
    URL are refused with `TOKEN_010` until the account's email is verified, on a
    deployment that delivers email (`email_delivery`: SMTP or Resend; without it
    no address can be verified, so the rule does not apply), and
    the token endpoint refuses a `code` or `refresh_token` that is not a string.
    A password reset ("Forgot password") takes back, in its own transaction, the
    API tokens and OAuth grants issued before it: it sets the account's
    credential cutoff (a migration adds `credential_cutoff` and
    `api_token."issuedAt"`), from which every API token or OAuth grant whose
    chain began earlier, including a token minted by one, is refused; it deletes
    the account's OAuth grants, consents and unexchanged authorization codes; and
    the tokens are then marked revoked. Browser sessions are signed out as
    before. Paired hosts and routine webhook URLs record whether the owner's
    email was verified when they were issued (a migration adds
    `"issuedVerified"` to `host_pairing_token`, `host` and
    `automation_webhook`, backfilled from the owner's address as it is now);
    a reset unpairs the hosts, revokes the unspent pairing tokens and revokes
    the webhook URLs issued unverified, which only a deployment without email
    delivery issues, and keeps the rest. `POST
/v1/admin/users/{id}/set-password` now takes back what a reset does, and
    signs the account's sessions out; when it cannot, it answers `ADMIN_008`
    and is retried. A reset does not take back an OAuth exchange already past
    the grant gate at the instant of the reset (a window of milliseconds). If that transaction fails, the reset answers an error
    rather than success (the new password is already stored; resetting again
    from a new link completes it). Better Auth's
    rate limit keys on the client address `TRUST_PROXY` trusts (the socket's at
    `0`), never on `X-Forwarded-For` as sent. Social-login provider tokens are
    stored encrypted. A migration renames `oauthApplication."redirectURLs"` to
    the `redirectUrls` Better Auth writes, which had broken MCP client
    registration.
  - `@oppenheimer/cli`: `opp login` on an unverified account says to verify the
    email first instead of pointing at a missing permission.
  - `@oppenheimer/translations`: the message for `TOKEN_010`, and the copy of
    the console's Resend verification email action.
  - `@oppenheimer/frontend-core`: `useSendVerificationEmail` and
    `IAuthClient.sendVerificationEmail`, a new verification link to the
    signed-in account's own address.
  - `@oppenheimer/frontend-web`: `ErrorAlert` draws `TOKEN_010` with a Resend
    verification email action that says where the link went, or that it could
    not be sent (Add host, onboarding's host step, a routine's webhook URL, the
    MCP consent screen).
  - `@oppenheimer/web`, `@oppenheimer/mobile`: their auth clients send the link
    through Better Auth's `send-verification-email`.

- b05c825: DeepSeek V4.1 Flash 1214, released 2026-12-14, for the bots and OpenCode's
  picker.

  - `@oppenheimer/shared`: `deepseek` in `BOT_PROVIDERS`, last in
    `BOT_PROVIDER_PREFERENCE`, with `deepseek-flash` (DeepSeek V4.1 Flash 1214,
    the default) and `deepseek-v4-pro`, low/high/max effort, 1,048,576-token
    windows, no images. OpenCode's `deepseek/deepseek-flash`, the alias that now
    serves 1214, is labelled DeepSeek V4.1 Flash 1214 and listed first.
  - `@oppenheimer/backend-agents`: provider `deepseek` on the Claude engine,
    through DeepSeek's Anthropic-compatible endpoint
    (`https://api.deepseek.com/anthropic`), told the catalog's window, without
    web search (`claudeBuiltInTools`).
  - `@oppenheimer/api`: `deepseek` in every provider check (credentials, bots,
    turns, model calls, usage, the utility and voice-polish choices); its key is
    stored like GLM's.
  - `@oppenheimer/web` and `@oppenheimer/design-system-web`: DeepSeek's row in
    Settings → Model providers, drawn with DeepSeek's whale (`AgentMark`
    `deepseek`, from Lobe Icons).

- f6e53ad: Google and GitHub sign-in work in the desktop app. They open your browser, and once you are signed in there the app is too. Creating an account works the same way and continues in the app. Before, the app said to use email and password.
- bc588d1: A WhatsApp number that is logged out or unlinked, and a Gmail account Google stops accepting, now land in the Inbox the moment the control plane learns of it, with the way back on the card: Pair again in Settings for WhatsApp, Reconnect for Gmail. The item leaves by itself once the connection is back, and a later drop is a new item. Both accounts' responses now carry `disconnectedAt`, and the Inbox's Type filter has Connections.
- 3666563: A bot's routine can be edited by hand from its Routines tab.

  - `@oppenheimer/api`: `PATCH /v1/bots/:id/routines/:routineId` takes `name`
    and `prompt` beside `enabled` (any of them, at least one). A name or prompt
    change takes the editing credential's scopes, as `update_routine` does.
  - `@oppenheimer/shared`: `botRoutineTaskSchema`, `BOT_ROUTINE_NAME_MAX`,
    `BOT_ROUTINE_PROMPT_MAX`; `updateBotRoutineSchema` widened; the bundled guide.
  - `@oppenheimer/api-client`: regenerated.
  - `@oppenheimer/frontend-consumer`: `useUpdateBotRoutine`.
  - `@oppenheimer/web`: the card's pencil opens Edit routine (name, prompt, and
    when it runs read-only with Ask in chat) instead of going to the chat.
  - `@oppenheimer/translations`: `bots.settings.routines.dialog.*`; `edit` reads
    "Edit routine".

- 3b73d6f: The API reports errors to Sentry when `SENTRY_DSN` is set.

  - `@oppenheimer/backend-error-reporting` (new): the `ErrorReporter` port,
    its Sentry driver and a no-op, `initErrorReporting` (run before Nest so
    HTTP, Express, Postgres, ioredis and BullMQ are traced) and
    `ErrorReportingModule`. Every event is scrubbed: no body, cookie, token or
    secret-named parameter, and the user reduced to an id.
  - `@oppenheimer/backend-core`: `AllExceptionsFilter` reports every 5xx, an
    unforeseen one as an error and a curated one as a warning grouped by its
    code, with the route, the user and the workspace.
  - `@oppenheimer/api`: a BullMQ job out of retries is reported, whichever
    processor ran it; a bot turn that threw outside the catalog, or that the
    engine failed without a kind, is reported with its bot, provider and model.
    `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_RELEASE` and
    `SENTRY_TRACES_SAMPLE_RATE` are new; the dev deployment sets the release to
    its commit. The unused `@sentry/nestjs` dependency moves into the package.

- 55074ef: Every list that answered a bare array of any length is also served a page at a
  time, at the same path with `/page`: approvals, notices, Inbox marks, a bot's
  memory, Slack apps, calendar events, sessions, invitations, organizations,
  workspaces, API tokens, flag segments, roles, GitHub tokens and installations,
  hosts and pairing tokens walk by `limit` and `cursor`; the repositories a
  person's GitHub tokens or a cloud vendor reach page by `page` and `limit`. Each
  says its `total`, in one order with no ties, and past the 50, 100 or 1,000 rows
  the array stops at. The arrays answer as before. The console, the phone and
  `opp` read the pages, so nothing past an old cut is missing from them, and the
  MCP server's `list_hosts` pages when it is given `limit` or `cursor`.
- aff2cca: Analytics prices every model the bots, Codex and Antigravity offer, not only
  Claude's: OpenAI, Gemini (Gemini 4 Neon among them), Grok, GLM, DeepSeek, Kimi
  and Muse, each read off its provider's pricing page with the date. A model
  with no published price still reads "No price".

  A bot on OpenAI or a ChatGPT sign-in now records the tokens written to the
  prompt cache apart from its input, since GPT-5.6 and later charge more for them.

- 281c31e: Every open session that has been quiet past the threshold is unattended,
  whatever its state: idle, done, blocked, stopped, failed or never ready. Only
  a working agent, a close under way, a closed session and a muted one are left
  out, and the mute is the API's, per person, so every browser follows it.

  - `@oppenheimer/api`: the quiet clock starts on a session's request, a retried
    start, its first failure and its first stop; a migration backfills it and
    stages idle checks. `PUT /v1/sessions/{id}/mute` (`sessions:write`) mutes or
    unmutes a session for the caller, kept in `session_mute`; a session's
    response carries `muted`, and a muted one has `unattended: null`.
  - `@oppenheimer/shared`: `setSessionMuteSchema`.
  - `@oppenheimer/frontend-consumer`, `@oppenheimer/web`: the row menu and the
    selection bar mute through the API (`useSetSessionsMuted`); the mutes a
    browser kept in localStorage are handed to the API once
    (`useAdoptDeviceMutes`). Done on a session's "waiting on you" item no
    longer hides its reminder.
  - `@oppenheimer/api-client`: regenerated.

- d68e9c4: New session's folder picker searches the host by name.

  - `@oppenheimer/shared`: the link gains `fs.find` and `fs.found` and the
    `fs.find` capability; `hostFolderSearchQuerySchema` is the endpoint's query.
  - `@oppenheimer/runner`: answers `fs.find` with a walk under home bounded by
    depth (4), directories read (20,000) and time (400 ms), that skips hidden
    directories and dependency trees and does not walk into git repositories.
  - `@oppenheimer/api`: `GET /v1/hosts/{id}/folders/search?q=`, refused as a
    listing of home is.
  - `@oppenheimer/api-client`: `searchHostFolders`.
  - `@oppenheimer/frontend-consumer`: `HostsRepository.searchFolders`,
    `useHostFolderSearch`, `HostFolderSearch`.
  - `@oppenheimer/web`: typing narrows the listed folder to names that hold
    what is typed, those that start with it first; `~billing` is read as
    `~/billing`; a bare name is searched for under home after typing pauses,
    and what is found shows under the listing; a search the host could not
    make says why there, except on a runner too old to search.
  - `@oppenheimer/translations`: `sessions.new.folder` gains `searchHeading`,
    `searching`, `searchTruncated` and `searchFailed`; `emptyFiltered` says
    "in its name".

- f5b1118: Gemini as a bot model provider, on a Gemini API key.

  - `@oppenheimer/shared`: `gemini` in `BOT_PROVIDERS`, after Grok and before
    GLM in `BOT_PROVIDER_PREFERENCE`, with Gemini 4 Neon (the default), Gemini
    4 Carbon, Gemini 4 Hydrogen and Gemini 3.8 Flash; Neon and Hydrogen take
    effort up to `xhigh` (`GEMINI_API_XHIGH_LEVELS`).
  - `@oppenheimer/backend-agents`: `GeminiBotEngine`, the OpenAI engine in Chat
    Completions mode pointed at the Gemini API's OpenAI-compatible endpoint;
    `ResponsesEndpoint.chatCompletions` for an endpoint with no Responses API.
  - `@oppenheimer/api`: `gemini` in every provider check (credentials, bots,
    turns, model calls, the utility and voice-polish choices); its key is
    stored like OpenAI's.
  - `@oppenheimer/web`: Gemini's row in Settings → Model providers, drawn with
    Antigravity's mark in the model button.

- bdc964b: A GitHub event starts an automation or routine run, and wakes a bot or a
  session following a pull request, only when an insider of the repository
  caused it: its owner, a member of its organization or a collaborator, by
  GitHub's `author_association`. A stranger's issue, comment, review, mention or
  pull request on a public repository starts nothing and records no skipped run.
  A label counts when someone other than the item's author added it, a check
  only on a branch of the repository (never a fork's commit), and a push, merge
  or release always. An event that carries no association fails closed.

  A routine webhook URL issued through the API without `signed` is now signed
  when the deployment can keep a secret (`BOTS_PROVIDER_KEY`); URLs already
  issued keep what they had. A signed request posted a second time inside its
  five-minute window is refused with `AUTOMATIONS_011`, whatever
  `Idempotency-Key` it carries.

- 66dac20: A Gmail routine trigger can follow items by state (`track`): it catches up once on a bounded window after a first watch, a re-enable or a history gap, as one wake of the items' current states, and afterwards wakes only when an item's state changes, so a reminder repeating a state stays quiet. Every other mail watch still starts from now.
- 33cb1d8: Grok as a bot model provider.

  - `@oppenheimer/shared`: `xai` in `BOT_PROVIDERS`, after OpenAI and before GLM
    in `BOT_PROVIDER_PREFERENCE`, with Grok 4.7 (effort low to extra high) and
    Grok Build 0.1 (no effort) in its catalog row.
  - `@oppenheimer/backend-agents`: `XaiBotEngine`, the OpenAI engine pointed at
    xAI's Responses API (`api.x.ai/v1`).
  - `@oppenheimer/api`: `xai` in the provider checks of `bot`, `bot_turn` and
    `model_provider_credential`; its key is stored like OpenAI's.
  - `@oppenheimer/web`: Grok's row in Settings → Model providers, drawn with
    Grok Build's mark in the model button.

- 3e1fa7d: A view-only guest on a shared session can scroll its terminal back. Its
  wheel never reaches tmux (a read-only client), and tmux's copy mode is the
  pane's, so scrolling there would move the owner's view: the guest's first
  notch up asks the host for the pane's scrollback instead (`history.ask` on
  the attach socket, `attachment.history` on the link, capability
  `attachment.history`), read with `capture-pane -e` (up to 5,000 lines, its
  last 384 KiB), and the console draws it over the live grid with its
  colours. Scrolling to its end, Escape or Back to live returns to the live
  pane, which never stopped following.
- aeeb48b: The product's mark is a white fedora on an ink tile, the same in both
  themes: `BrandMark` draws it (new `--brand-tile` and `--brand-hat` tokens).
  It is the rail's top, `RailMark`, a link home in the console, and stands
  beside the name on sign-in and the public pages; the console's and the
  docs' favicons and the extension's icons are the same drawing.

  A bot with no photo shows a drawn face instead of its initials: a round
  face in its avatar colour wearing a hat, cut out like a sticker on a darker
  shade of that colour. The hat, eyes and mouth are picked from the bot's id,
  so the face survives a rename. `BotAvatar` and `BotItem` take `face`
  (`{ color, seed }`, the bot's colour and id) in place of `color`, and
  `AvatarColorPicker` takes `seed`; without a `face` they draw the initials
  on the control fill.

  A bot's owner picks its face in Profile, under the colour: `BotFacePicker`
  offers a row each for the hat, the eyes and the mouth, drawn in the bot's
  colour, and Use its own face goes back to the id's. It is stored as
  `bot."avatarFace"` (`jsonb`, null until picked, held by
  `CHK_bot_avatar_face`), sent as `avatarFace` on `PATCH /v1/bots/:id` and
  answered on every bot; `BotFaceSpec` takes it as `parts`, and the
  consumer's `BotEntity.face` hands the three together.

  `Wordmark` is the name alone again; the console's rail carries the mark at
  its top (`RailMark`, now `BrandMark`, a link home with the `nav.home` name).

- 291469b: Hidden sessions: a session can be kept out of the console's sidebar and
  shown again, and it runs the same either way.

  - `@oppenheimer/api`: a `session.visibility_set` log entry folded into
    `work_session.hidden` (migration `AddSessionHidden`).
    `PUT /sessions/{id}/visibility` hides or shows a session. `POST /sessions`
    and `POST /sessions/cloud` take `hidden`, and the session response carries
    it. The bots' `start_session` and `start_cloud_session` take `hidden`.
  - `@oppenheimer/shared`: `createSessionSchema` and `startCloudSessionSchema`
    gain `hidden`; `setSessionVisibilitySchema`; `sessionLaunchBody` takes
    `hidden`.
  - `@oppenheimer/frontend-consumer`: `SessionEntity.hidden`,
    `sessions.setHidden` and `useSetSessionHidden`.
  - `@oppenheimer/frontend-web`: `useStoredBoolean`, a boolean kept on this device; Pinned only and Show hidden sessions read through it.
  - `@oppenheimer/web`: Hide / Show in a session row's menu. The filter menu
    gains Show hidden sessions, with a count. While it is on, hidden sessions
    are listed marked Hidden.
  - `@oppenheimer/cli`: `opp sessions run --hidden`, `opp sessions hide <id>`,
    `opp sessions show <id>`.
  - `@oppenheimer/mcp`: `start_session` takes `hidden`; `set_session_visibility`.
  - `@oppenheimer/translations`: `sessions.sidebar.hide`, `show`, `hidden`;
    `sessions.filters.showHidden`; the toasts `sessionHidden` and `sessionShown`.

- fda123f: A host's own desktop in the console: a Desktop tab beside a session and a Desktop page per host in Settings, watching until Take control, with Full screen. The host's owner shares it with `runner desktop on`; the runner signs in to the screen-sharing server on its loopback with credentials that stay on the host, and drops the browser's input until it takes control.
- a74c86a: A watched desktop shows the host's pointer. Apple's Screen Sharing never says where its pointer is, so on a Mac the runner reads it with CoreGraphics and sends `desktop.pointer` while the reader watches (about thirty a second, only when it moves); the relay forwards it as a `pointer` frame, and the console's Desktop viewer draws the host's own cursor shape there, scaled with the screen. Nothing is drawn while the reader is in control.
- fcd2202: A host's preferences are chosen from the console: Settings → Hosts, a host's
  Settings…, sets idle stop, agent updates, WhatsApp, Telegram, the device
  screen width and the release channel on the host's runner. A variable in the
  runner's environment still wins, and the console shows it as set on the host.

  - `@oppenheimer/shared`: `host.settings.set` takes the preference fields and `host.settings` answers `preferences`, gated on the `host.preferences` capability; `hostPreferencesChangeSchema` and `HostPreferencesDto`.
  - `@oppenheimer/runner`: names `host.preferences`; saves the choices in `config.json` under `preferences`, reads each setting from the environment first, then that, and restarts the service to apply a change.
  - `@oppenheimer/api`: `GET` and `PUT /v1/hosts/{id}/preferences`, with `SESSIONS_061`–`SESSIONS_064`.
  - `@oppenheimer/frontend-consumer`: `useSuspenseHostPreferences`, `useUpdateHostPreferences`.

- 966de10: Host sessions in the Claude app. Settings, Agents has **Show sessions in the
  Claude app**, one switch for the account (`PUT /v1/profile/claude-remote-control`,
  `claude-app:write`, a sensitive scope of its own). While it is on, every host of the account starts its Claude Code
  sessions with Claude Code's own Remote Control, so they also open in the Claude
  app and on claude.ai/code under the account the host's `claude` is signed in
  as. The control plane sends it to each host on `host.settings.set` at its hello
  and when it changes; a host whose `claude` has no `--remote-control` refuses it
  (`REMOTE_001`). Off by default; a session takes it at its next start or
  restart, and `runner remote-control` shows what the host was sent.
- 48da240: The Inbox's API. `GET /v1/bot-approvals?status=pending` reads the workspace's approvals across its bots, newest first, at most 100, each with `botId`, `botName` and `sessionId`, under `bots:read` and `IDX_bot_approval_org_status`. Every move of an approval (raised, decided, expired, run) now raises `BotApprovalChangedDomainEvent`, which the workspace stream sends as `botApproval.changed`.

  A new `inbox` module keeps a person's marks on Inbox items in `inbox_mark` (`done`, `low`, `snoozed` until a time, `deleted`; one per person, workspace and occurrence): `GET /v1/inbox/marks` (a snooze that has ended is left out), `PUT /v1/inbox/marks/:itemKey` and an idempotent `DELETE /v1/inbox/marks/:itemKey`, under the new `inbox:read` / `inbox:write` scopes, which, like `profile`, no role backs, and the `inbox` release flag. Each write sends `inboxMark.changed` to that person's streams only. Errors `INBOX_001`–`INBOX_004`.

  `@oppenheimer/shared` adds `INBOX_MARKS`, `putInboxMarkSchema`, `inboxItemKeySchema`, `findWorkspaceBotApprovalsSchema` and the two events; the console refetches `['bots', 'approvals', 'pending']` and `['inbox', 'marks']` on them.

- 1484bc6: The Inbox takes bulk actions. Check rows (on hover, shift-click for a run, or Select in a row's menu), then mark them all done, deprioritize, snooze or delete them from the bar that replaces the list's head. Escape clears the selection. The API marks a whole selection in one request, `POST /v1/inbox/marks/batch`, checking every key before it writes any.
- 25088d1: The Inbox is permanent: the `inbox` release flag, on by default and due to
  expire on 2026-12-31, is gone. The rail and the phone's tab bar always show
  the item, `/inbox` always opens it, and the `/v1/inbox` routes no longer
  answer `FLAG_003`. Targeting stored for the key is ignored.
- aac0c9c: The Inbox reads past its caps: `POST /v1/inbox/marks/lookup` answers the marks on up to 200 item keys, so the console no longer loses a done mark once 1000 newer marks exist; `GET /v1/inbox/reports` is paged by `limit` and `cursor` and answers `{ data, meta: { limit, nextCursor } }` (a breaking change for a caller that read the bare list); pending bot approvals and bot notices are read without the cap of 100; and the Inbox walks every failed run of the last 24 hours. `POST /v1/inbox/marks/batch` answers the marks on its selection.
- 7c0a70c: Inbox reports, the API. The `inbox` module stores its one item, a report, in `inbox_report`: `POST /v1/inbox/reports` takes a title, a body, a source and a link as `multipart/form-data` with up to 4 PNG, JPEG, GIF or WebP pictures of up to 5 MB each under `images`, judged by their bytes and kept in storage; `GET /v1/inbox/reports?status=open|answered` lists the workspace's, newest first, at most 100; `GET /v1/inbox/reports/:id` is what the sender polls for the answer; `GET /v1/inbox/reports/:id/images/:imageId/content` reads a picture. These are under the new `inbox-reports:read` / `inbox-reports:write` scopes, which, like `inbox`, no role backs. `POST /v1/inbox/reports/:id/answer` is under `inbox:write`, so a token holding only the report scopes cannot answer what it asked; a report is answered once. Each send and answer reaches the workspace's streams as `inboxReport.changed`. Errors `INBOX_005`–`INBOX_009`.
- c63402e: Answer a session's question or permission from anywhere but its terminal
  (the server half of the Inbox's slice 4).

  - `@oppenheimer/shared`: `SessionDecision` (a `question` from
    `AskUserQuestion`, or a `permission` dialog), the `agent.decision` payload,
    `answerSessionDecisionSchema`, and `@oppenheimer/shared/sessions` with
    `questionKeys`, `permissionKeys` and `QUESTION_KEY_GAP_MS`, moved from the
    console so the API types the same keys. The Go twin of the decision is
    generated (`emit-session-decision.cjs`).
  - `@oppenheimer/runner`: reports `agent.decision` when what a blocked agent
    waits on appears, changes or clears: the transcript's open
    `AskUserQuestion`, else Claude Code's permission dialog read off the
    screen.
  - `@oppenheimer/api`: folds it as `pendingDecision` (a new `jsonb` column),
    answers it on sessions as `decision`, and adds
    `POST /v1/sessions/:id/decision`, which types the answer into window 0 as
    `session.input` and records `decision.answered`. New codes `SESSIONS_032`
    (already answered or changed), `SESSIONS_033` (does not fit) and
    `SESSIONS_034` (host offline).
  - `@oppenheimer/api-client`: `answerSessionDecision`, and `decision` on
    `SessionResponseDto`.
  - `@oppenheimer/frontend-consumer`: the chat view imports `questionKeys`
    from `@oppenheimer/shared/sessions`.
  - `@oppenheimer/translations`: messages for `SESSIONS_032`–`SESSIONS_034`.

- ac40af9: What the Inbox keys an occurrence by: a session now reports `observedSince` (when its agent entered the state it was last seen in) and `stateSeq` (bumped on every change of `lifecycle`), and every pull request row carries its `headSha`, which only the briefing did before.
- f308cb9: The projects, milestones, bots and bot groups, and an installation's
  repositories and branches are paged and searched on the API. `GET /projects`
  and `GET /milestones` answer a keyset page with `q`, `GET /milestones/:id`
  reads one, `GET /bots` and `GET /bot-groups` answer a numbered page with `q`,
  and `GET /installations/:id/repositories` (with `ids`) and `…/branches` answer
  a page the API cuts from GitHub's listing. Each answers `{ data, meta }` where
  it answered an array. The console's pickers search the API as the reader
  types, say how many more match and when a read failed, and show a picked item
  off the page by its id; the sidebars walk a bounded number of pages and say
  when they stopped short. `opp projects list` and `opp bots list` take
  `--search`; the MCP server's `list_projects` and `list_bots` and the bots'
  `list_projects` and `list_bots` take a query and a limit.
- 1704898: Scheduled mail and the facts your bots learned about you page on the API. `GET /v1/mail/scheduled` answers `{ data, meta: { limit, nextCursor } }`, soonest first by a keyset cursor, instead of the soonest 100 with the rest cut. `GET /v1/bot-memory/person` is replaced by `GET /v1/bot-memory/person/about` (what you wrote, as `PUT` answers it) and `GET /v1/bot-memory/person/facts` (`{ data, meta: { limit, nextCursor, total } }`, newest first across your bots), instead of every fact at once. A cursor the list did not issue, or whose time is no instant, is a 400. Settings → Mail gets **Load later sends** and Settings → Memory **Load older facts**, with the heading counting every fact. `@oppenheimer/backend-ddd` adds `isPrintedTimestamptz` and `isUuidText` for checking a keyset cursor before Postgres casts it.
- 18eda7f: A line of a bot's `MEMORY.md` stays where it was put when the file is opened
  again. `PATCH /bots/{id}/memory` takes `after`, the line that a new or moved
  one stands under, and `GET /bots/{id}/memory/page` takes `order=placed` to read
  the facts as the document shows them; without it they come newest first, as
  before. What the bot learns goes on top, and a tidy-up leaves a line it did not
  change as it was, its id included. The bot's Memory settings follow the same
  order.
- 008609b: Several keys per model provider, and the next one taken when a key runs out of
  credit.

  - `@oppenheimer/api`: `model_provider_credential` holds up to
    `MODEL_PROVIDER_KEYS_MAX` rows per provider, in `position` order, each with a
    `spentAt` mark. `POST /v1/model-providers/:provider/keys` adds one (`BOTS_049`
    past the cap), `PUT …/keys/:keyId` replaces one and
    `DELETE …/keys/:keyId` removes one (`BOTS_050`). A bot turn the provider
    refuses for credit before it wrote anything marks the key and runs again on
    the next; a turn that completes on a marked key clears the mark.
  - `@oppenheimer/shared`: `MODEL_PROVIDER_KEYS_MAX`.
  - `@oppenheimer/frontend-consumer` and `@oppenheimer/web`: Settings → Model
    providers adds another key, and draws each of several keys on its own row
    with Remove and Replace, a spent one marked out of credit.

- 4e2dd1d: No reader holds the whole task list. `GET /v1/tasks` answers one page in
  board order, `{ data, meta: { total, limit, nextCursor } }` (50 unless asked,
  200 at most), by a keyset cursor on `(status, rank)` that refuses one it did
  not issue, and narrows in SQL by `projectId`, `milestoneId`, `sessionId`,
  `dueFrom`/`dueTo`, `status` (a comma list), `blocked`, `awaitingTriage` and a
  To do day (`todoDay`, `today`, `timeZone`), served by two new partial indexes.
  `GET /v1/plan/breakdown` counts the tasks in all and per project and
  milestone. The console's filter counts and milestones timeline read the
  breakdown; To do, its counts and Add tasks read the day; the Calendar its
  window; the Inbox the tasks awaiting triage; a project's page its blocked and
  in-progress tasks; the task dialog and Start session the one task. A walk
  stops at 2,000 tasks, and a page that fails or that bound is said above what
  was read (`TASKS_CLIENT_013`); the Calendar now says when its tasks failed to
  load instead of drawing none. The phone's board reads its columns a page at a
  time with Load more, its task screen the one task. `opp tasks list` walks the
  pages and says when it stopped short; `list_tasks` takes `status`, `cursor`
  and `limit`.
- 2e5879e: Observability for the bots, the cache and the logs. The API exports `bot_engine_*` metrics for every bot turn and completion (runs by how they ended, failures by kind, tokens with the prompt cache's share, duration, tool calls, retries) and `cache_reads_total` for the Redis cache (hits, misses, errors by namespace), with a Grafana dashboard and alerts for both. `LOG_FILE` also writes the API's log lines as JSON to a file, which `pnpm monitoring:up` now ships to Loki through Grafana Alloy, and `pnpm logs` queries with LogQL. `@oppenheimer/backend-cache` takes an `onRead` observer; `@oppenheimer/backend-core`'s logging takes a `file`.
- 94b1eec: One `SECRETS_MASTER_KEY` stands in for the six sealing keys. Each area
  (bots' provider keys, the calendar, Gmail, Cloud agents, Slack, GitHub user
  tokens) gets a key of its own derived from it with HKDF-SHA256; an area's own
  variable, when set, still wins, so a deployment that set one keeps every
  secret sealed under it. The dev deployment's `setup` generates one, which
  turns on the four areas it had no key for.
- 5ecd83f: What an agent did reads the same in a bot's chat and in a session's: one line
  per call, its words, command and facts on one baseline, only "failed" and the
  reason in red. A bot's line now names the command it ran, not its folder or its
  host, and a session's tells a web search from a page it opened. The design
  system's `ToolCallGroup`, `ToolCallRow`, `ToolCallLive`, `ReasoningRow`,
  `SubagentRunCard` and `SubagentRow` are gone: a `Trace` draws them all.

  A run of one kind says what it did ("Ran 3 commands") and a mix "Used 4 tools".
  A bot's step now carries what became of a call that answered without an error
  (`outcome`): one waiting on a card reads "Asked to run", and one that did
  not do its work, or may not have (its host refused it, was offline or never
  answered, a page did not confirm a submit, a command ended with an exit code, no image,
  forecast, place, product page or attachment could be had, a form was not valid, a
  limit was reached), says "failed" and why. The line that reports a call run
  after a yes on its card still says "Done", whatever came of it. The phone app keeps its
  own drawing.

- 5c1c275: One walk of a paged list: `walkPages` in `@oppenheimer/shared/paging` reads
  page by page up to a bound, keeps each item once by its key, throws when the
  first page fails and keeps what it read when a later one fails, saying why it
  stopped (`{ reason: 'bound' }` or `{ reason: 'failed', cause }`). The
  console's `walkPages` in `@oppenheimer/frontend-core` is that walk with the
  stop said as an `AppError`, and `opp tasks list` is a caller of it, with the
  console's bound (`TASK_WALK_PAGES_MAX`, now in `@oppenheimer/shared`); it also
  ends at a cursor it already sent instead of reading it again.

  One rule for which tasks are on a To do day: `todoReasonsOf` in
  `@oppenheimer/shared/plan` says why a task is on a day (its own, carried, or
  overdue, done that day read in the reader's zone, never when taken off To
  do). The console orders and narrows the day by it, and `GET /v1/tasks?todoDay=`
  answers exactly the tasks it gives a reason, held to it case by case against
  Postgres.

  One read for a project's page: `GET /v1/tasks` takes `blockedOrDoing`
  (`true` for the tasks waiting on a person or in progress, `false` for the
  rest), and the page walks it once and splits what it answers into Needs
  input and In progress, where it walked twice and merged the two.

- bb8df3a: The whole repository validates with one Zod 4, and the API's DTOs with
  nestjs-zod 5, unpatched. What a request may hold is unchanged but for this: a
  text's limits count characters rather than UTF-16 units, so an emoji is one,
  and a whole number past 2^53 − 1 is refused. The English `reason` of an
  `invalidParams` entry reads as Zod 4 words it. The OpenAPI document now carries
  the limits, patterns and defaults of every query parameter, and names a few
  it left out.
- a3a780b: `opp` and the MCP server: people, scripts and agents on other hosts drive
  Oppenheimer over the API.

  - `@oppenheimer/cli`: new. `opp hosts`, `projects`, `sessions
list|get|run|send|wait|stop|close`, `automations
list|create|run|pause|resume|delete`, `bots list|chat`, `tasks
list|add|move`, `tokens` and `mcp install|status`, on a scoped API token
    that `opp login` pins to the caller's workspace. Built from the Flama
    boilerplate's `cli` plugin.
  - `@oppenheimer/mcp`: new. The same verbs as MCP tools over stdio and
    Streamable HTTP, offered only when the credential's scopes cover them.
    Built from the Flama boilerplate's `mcp` plugin; a blank variable in the
    environment now reads as unset.
  - `@oppenheimer/http-client`: new. The transport both clients call the API
    through (`HttpClient`, `HttpTransportError`) and `readProblem`, which reads
    a failed answer's problem document once for both.
  - `@oppenheimer/api`: `POST /v1/sessions/{id}/prompt` types a follow-up
    prompt into a session's agent for a person's credential (`sessions:write`),
    the command the bots already use, logged as `{ kind: 'person', userId }`,
    and answers `{ seq, session }`: where the prompt landed in the log.
  - `@oppenheimer/shared`: `sendSessionPromptSchema`, and in
    `@oppenheimer/shared/sessions` what both clients launch and wait with:
    `sessionLaunchBody`, `pickProjectCheckout`, `isSessionSettled`,
    `agentTookWorkAfter` and `isWorkSettled`.
  - `@oppenheimer/api-client`: `sendSessionPrompt` and
    `SentSessionPromptResponseDto`.

- da6226c: Settings → Memory, at the account: what all your bots know about you, in one
  place, the way Claude's memory works. _About you_ is a text you write
  (`person_memory`, up to 4,000 characters), in the system prompt of every bot
  you made in the workspace and never changed by a bot. Under it is every fact
  about you that a bot of yours learned, naming the bot that keeps it; edit,
  move and forget act on that bot. `GET /v1/bot-memory/person` reads both and
  `PUT /v1/bot-memory/person/about` writes the text.
- 2895d4f: The Plan board reads each column a page at a time: `GET /v1/plan/columns/:status`
  answers 50 tasks of a column in board order with the column's total and a
  keyset cursor, narrowed by projects and a milestone (`tasks:read`). Each
  column's head shows the API's count and **Load more** after its last card reads the
  next page; a page that fails keeps the cards shown and offers Try again. A move
  between columns leaves and enters the columns' pages at once, both counts
  moving, and goes back if refused. Done's "Show older" fold leaves the web
  board, now paged like the others. `GET /v1/plan/counts` answers the board
  header's counts (open, in progress, done, overdue against the reader's
  `today`), which the Plan and Milestones headers, Plan's nav and the rail read
  instead of the whole task list. `POST /v1/tasks/:id/move` takes
  `position: 'end'` (instead of `afterTaskId`) to land a task after its column's
  last task, which Move to now sends.
- 9871b11: Plan's board drops the Later column and gains In review, between In
  progress and Done: `TASK_STATUSES` is `todo`, `doing`, `review`, `done`.
  A migration moves every task in Later to the end of To do, in its order,
  and bumps its version. Attaching a session still moves a task in To do to
  In progress. The CLI's and MCP server's status choices, the bots' plan
  tools and `tasks.columns` follow.
- bf71f50: Plan's tasks have a priority: Urgent, High, Medium or Low, or none (the default). The task dialog has a Priority row, a card shows it with Linear's icons in a colour per level (Urgent a red "!" square, High orange, Medium blue, Low grey), and TODO's Add tasks lists urgent work first. Priority never reorders a column. Bots, `opp tasks add --priority` and the MCP `create_task` can set it.
- 250c8d6: Plan's To do is what you mean to work on, not only what is due: a task has a To do day (`focusDate`) apart from its due date, set in the task dialog, by the dashed row or with Add tasks. To do lists what is put on the day and what is due on it, keeps unfinished work from earlier days until it is done, and keeps a task ticked done on the day it was done.
- 9133459: A bot is now one of eight plush scientists: Meitner, Oppie, Albert, Bohr, Curie,
  Noether, Feynman or Wu. Its face is in the sidebar, and where it is drawn large
  in the chat (the side panel, an empty chat) the whole character moves with what
  the bot is doing: idling, working, asking for you, or asleep while its computer
  is off. A new bot called after one of them starts as that character,
  and Profile picks another. This replaces the drawn face and its hat, eyes and
  mouth.
- 04188eb: An archived project can be restored. `POST /v1/projects/{id}/restore`
  (`restoreProject` in the client) brings the same row back with its slug, so
  nothing is reissued, and announces `project.changed`; restoring an active
  project changes nothing. The automations its archive paused stay paused.
  A bot does it with `restore_project`, which runs like the other project
  writes, and `archive_project` no longer says an archive is final.
- a80436f: A project may hold no repository. It is a place for tasks, milestones,
  memory and sessions before it is a set of repositories, and folder and
  terminal sessions need none.

  - `@oppenheimer/shared`: `projectRepositoriesSchema` accepts an empty list;
    a default is required only when the project holds a repository.
  - `@oppenheimer/api`: the project aggregate and `PROJECTS_006` no longer
    refuse an empty list. The code still names a list with no default, a
    repository twice, more than twenty, or a blank base branch.
  - `@oppenheimer/web`: the project dialog saves a named project with no
    repository, and removing the last repository sends an empty list.
  - `@oppenheimer/translations`: `errors.byCode.PROJECTS_006` reads the rule
    as it now is.

- d07a798: A list read from GitHub, Google Calendar or Cursor says when the provider had
  more than is read: `stoppedShort` on the pages of an installation's
  repositories, a repository's branches and Cursor's repositories, and on each
  account of a Google calendar read. A repository past the cap is asked for by
  its id instead of answering as missing, and a pull request whose files or
  reviews were cut short is never put in the quick lane. Two writes to one GitHub
  installation, calendar event, Google connection or outgoing mail no longer
  undo each other. A Google or Cursor call that never got an answer says so
  without quoting the network error, which stays in the log.
- 146d7d1: The review deck: the PR queue one pull request at a time.

  - `@oppenheimer/api`: `GET /v1/pulls/:installationId/:githubRepoId/:number/brief`
    answers a pull request's brief for its head commit (one sentence, up to four
    points, where to look first, the description's pictures), written by the
    deployment's model (`LLM_*`) and kept per commit, or taken from the
    description when there is no model.
  - `@oppenheimer/web`: `/pulls/review`, a third view in the Pull requests
    sidebar. A full-width card per pull request with its brief and one
    link to review it in depth; Pass, Comment or Request changes, Approve,
    Approve and merge and Merge each move to the next card, by button or key. Review next in the queue opens it, and a pull
    request opened from a card goes Back to that card.
  - `@oppenheimer/frontend-consumer`: `useSuspensePullRequestBrief`,
    `usePrefetchPullRequestBrief` and the `PullRequestBrief` type.
  - `@oppenheimer/api-client`: regenerated.
  - `@oppenheimer/translations`: `pullRequests.deck` (its buttons reuse `pullRequests.review`), `pullRequests.sidebar.review`
    and `pullRequests.detail.backToDeck`.

- d4606c6: Pull requests on the 2026-10-13 screens, without the chat and the review
  agent.

  - `@oppenheimer/shared`, `@oppenheimer/api`, `@oppenheimer/api-client`: a
    review's verdict is `comment`, `approve`, `approve_and_merge` or
    `request_changes`. `approve` only approves now; `approve_and_merge`
    merges at once when GitHub allows it and otherwise turns on GitHub's
    auto-merge, answering `{ merged, autoMerge }`. The queue is ordered by
    lane (Deep first) and then the longest wait, and the path to merge is
    three gates (checks, conflicts, merge).
  - `@oppenheimer/frontend-consumer`: `ReviewOutcome`; the activity read
    (`usePullRequestActivity`) is removed.
  - `@oppenheimer/web`: a pull request is Description and Changes (a link to
    `?view=briefing` opens the description); the queue filters by repository,
    Difficulty, Checks and Waiting, with `j`/`k`, Enter and `/`; Review opens
    the changes; Settings → Watched repositories is where watching is set.
  - `@oppenheimer/design-system-web`: `MergePath` is the one-row status strip;
    `PullRequestTable` folds in three widths (1080px, 720px); `ChipSelect`
    options take a `count`. `FactTile`, `FactGrid`, `DiffCommentLink` and the
    Stepper's horizontal orientation are removed.
  - `@oppenheimer/translations`: the new queue, review, Settings and toast
    copy; the briefing, rail, activity and lane-reason keys are removed.

- 1ee269e: Rate limits are kept before the provider says them, and a bot treats one as
  a wait.

  - `@oppenheimer/backend-core`: `UpstreamLimiter` takes a `budget` (units a
    window per bucket) and `exchange` a call's `cost`; a call the window cannot
    hold pauses the bucket until the window ends and is refused without being
    sent, shared across replicas through the store's `incrementBy`.
    `GoogleOAuthClient.fetch` takes the call's units. `upstreamRateLimitOf`
    reads `{ system, resetAt }` back off any integration's rate-limit problem.
  - `@oppenheimer/backend-cache`: `CacheService.incrementBy`, one atomic add
    that sets the TTL of a new key.
  - `@oppenheimer/api`: Gmail spends each call's quota units from 12,000 a
    minute per account. A bot's tool answers a rate limit as who is limiting,
    until when, and not to retry in the turn, without the provider's text; a
    bulk Gmail write the limit stopped partway answers what it changed and what
    it did not reach; and a goal's next turn waits for the limit's end instead
    of running into it again.

- b11a949: A finished task ends with a recap: a bot woken because a session it follows completed ends its report with a recap of that session, and the note the runner writes for each session tells its agent to end every task it finishes with one.
- cad5a92: The console's Pull requests section is removed: the rail item, the queue, the review deck, the pull request page and its brief, the For review list and the bots placed there, and the phone's Pull requests screen. Analytics → GitHub and Settings → Watched repositories stay, and so do the Inbox's PR cards, which now open on GitHub. Review sessions bots start are listed in Sessions.

  - `@oppenheimer/shared`: `BOT_SECTIONS` no longer has `pulls`; a migration removes it from every bot.
  - `@oppenheimer/api`: the endpoints only the removed pages called are gone (a pull request, its files, comments, activity and brief, submitting a review, adding a comment, starting and listing review sessions). Saving the utility model needs `bots:write` and `sessions:read`; it writes session titles only.
  - `@oppenheimer/design-system-web`: `DiffFileTree`, `MergePath`, `PullRequestHeader`, `PullRequestTable` and its rows, `ReviewDecision` and `SubmitReviewButton` are removed; `DiffView` draws a unified patch only.
  - `@oppenheimer/frontend-web`: `PaneBar` is no longer exported.
  - `@oppenheimer/frontend-mobile`: `TabPlaceholder` is removed.

- 0a0c8a4: TODO: each open row, and the task dialog beside its TODO day, has a Remove button that takes the task off TODO, off every day and whatever its due date, until it gets a TODO day again or its due date changes. Tasks carry `offTodo`, which `PATCH /v1/tasks/{id}` takes.
- 1dbae54: A failed session start can be tried again. The start pane's **Try again**
  sends the host the same start, for the same session and with the same task
  (`POST /v1/sessions/{id}/retry`, `SESSIONS_052` for a session whose start did
  not fail), and draws the new attempt in place. A host whose Claude Code is not
  signed in to claude.ai refuses a cloud start with `SESS_019`, which the pane
  explains; the CLI's own words reach the console without its terminal escapes
  and with their spaces.
- 6917f62: Review sessions: a pull request's Chat tab starts Claude Code on one of your hosts, in a worktree of its head branch, on a review prompt that opens with a two-or-three-line take, then shows its terminal with an input line under it. Review sessions are listed under For review in the Pull requests sidebar and left out of Sessions (`origin = 'review'`, `pull_request_review_session`). New routes: `POST /pulls/…/review-session` and `GET /pulls/review-sessions`; a fork's pull request is `PULLS_002`. The pull request detail says whether its head is in a fork (`fromFork`).
- 6168d0e: A bot's routine can run on a custom schedule: a five-field cron expression the bot writes from your words, for what once, hourly, daily, weekdays, weekly and monthly cannot say (several times a day, every 15 minutes during work hours, the last weekday of the month with `LW`, the second Tuesday with `2#2`, the last Friday with `5L`). It keeps the zone and the daylight-saving rules every schedule has, fires at most every five minutes, and the Routines tab and the approval card say it in words, never as the raw fields. A session automation does not take one; its editor has no field for it.
- dee294e: The run-history chart beside the automations runs list draws the period the list picked; `GET /automation-runs/history` takes `from` and `to`.
- d69ddc4: A session carries the agent's own word on what it is doing, when it gave
  one through OSC 7501 (the runner's `pty` wrapper keeps it).

  - `@oppenheimer/shared`: `sessionAgentReportSchema` (`state`, `kind`,
    `progress`, `message`, `title`) and its state and kind lists.
  - `@oppenheimer/api`: the fold keeps the `program` of the last
    `agent.observed` as `work_session.agentReport` (migration
    `FoldSessionAgentReport`), clears it on an observation read off the
    screen and when the session stops, fails, closes or starts again, and
    answers it as `agentReport` on every session.
  - `@oppenheimer/api-client`: `SessionAgentReportResponseDto`.
  - `@oppenheimer/frontend-consumer`: `SessionEntity.agentReport`.
  - `@oppenheimer/web`: the session bar follows the state word with why the
    agent waits ("Needs your permission") and its own message.
  - `@oppenheimer/translations`: `sessions.session.agentReport`.

- e511fb2: A session's changes can be read off its host, for the Review that comes next.

  - `@oppenheimer/shared`: the link gains `session.changes.read` and `session.changes`, gated on the `session.changes.read` capability, with their bounds; `sessionChangesResponseSchema` is the API's answer.
  - `@oppenheimer/runner`: answers `session.changes.read` with git over each checkout: every file changed since the branch left its base (or only what is not committed yet), untracked files included, with counts and patches kept under the link's frame.
  - `@oppenheimer/api`: `GET /v1/sessions/:id/changes?scope=base|uncommitted`, owner only (`sessions:read`); a host with no link or a runner without the capability is a state, no answer in 15s `SESSIONS_031`.
  - `@oppenheimer/api-client`: `findSessionChanges`.

- 2c0fbb5: Typing `/` in a host session's chat opens a menu of what `/<name>` runs: the project's skills and commands, then Claude Code's own commands (`/clear`, `/compact`, `/context`, `/cost`, `/init`, `/review`). The runner reads the project's from `.claude/skills` and `.claude/commands` in the folder the agent runs in and sends their names and descriptions with the chat's history (`attachment.chat`'s new `commands`); a host on an older runner gets the built-ins alone. The kit's `useCommandMenu` and `leadThenFollow` now drive both this menu and the bots one.
- ea93480: A Claude Code session read as a chat, a proof of concept behind
  `session_chat_view`.

  - `@oppenheimer/shared`: `attachment.chat` on the link (capability
    `attachment.chat`, `ChatEntryMaxBytes`, `ChatBatchMaxEntries`), `chat` on
    the attach socket, the `session_chat_view` release flag.
  - `@oppenheimer/runner`: while a browser is attached to a Claude Code
    session, the runner follows its transcript and sends each line compacted
    (no images, no thinking signatures, tool output and written files cut).
  - `@oppenheimer/api`: the relay hands `attachment.chat` to the attachment's
    browser, for a person the flag is on for and never through a share.
  - `@oppenheimer/frontend-consumer`: `SessionChat`, the entries read into
    turns of typed steps; `SessionStream.onChat`.
  - `@oppenheimer/web`: Terminal / Chat in a session's status bar; the chat
    draws turns, tool calls and the task list, and types into the PTY.
  - `@oppenheimer/design-system-web`: the `chat-ground` token.
  - `@oppenheimer/translations`: `sessions.chat.*`.

- c461e78: The console's session list reads only the sessions that are not resolved,
  so one read is one request however many sessions have been closed.

  - `@oppenheimer/api`, `@oppenheimer/shared`, `@oppenheimer/api-client`:
    `GET /v1/sessions` takes `resolved` (`true` or `false`, read as the
    literal): `false` leaves resolved sessions out, `true` keeps only them;
    absent, both, as before.
  - `@oppenheimer/frontend-consumer`: `SessionsRepository.findAll` asks for
    `resolved=false`. It walked every resolved tombstone and dropped them in the
    browser, which at 499 sessions with 20 open made each list read five
    requests; with the workspace stream refetching the list on every session
    change, that tripped the API's rate limit (`RATE_001`). A close the console
    watched that ends with its row gone re-reads that session's detail, since no
    list row writes it any more.

- c35650c: A session's name keeps following its conversation. A derived name is written again each time the conversation doubles in length (or the agent opens a new one), from the person's first and latest prompts and the current name, which the model keeps when it still fits. Claude Code cloud sessions are renamed too, from the chat copy the API holds, and a session adopted from claude.ai counts its title as a model's (`nameSource: model`), so it is no longer stuck with its first title. A name a person typed is still never replaced.
- e1bcfaa: A session is named once more as its conversation goes on. After the agent answers the person's second prompt, the model titles the session again from their prompts so far (never the agent's answers), recorded as `session.named` with `source: conversation`. It happens once per session, needs a configured model, and never replaces a name a person typed: a rename at any time stops it for good.
- 45d642b: A session runs in a new worktree or in a folder already on the host.

  - `@oppenheimer/runner`: the work folder is `~/oppenheimer/<account>/<workspace>/{repos,
agents, sessions}`, with bare stores and a `.oppenheimer/` marker in every
    folder the runner makes; a folder session runs in the person's folder and
    writes nothing there; `fs.list` lists a host's directories. The old
    `~/oppenheimer-ai/workspaces` layout is not migrated.
  - `@oppenheimer/shared`: `session.create` carries the account and workspace
    ids and either checkouts or a `folder`; `fs.list` / `fs.listing`; the
    `session.folder` and `fs.list` capabilities; `createSessionSchema` takes a
    `folder` instead of checkouts.
  - `@oppenheimer/api`: `work_session` records the place and the folder;
    `GET /v1/hosts/{id}/folders` lists a folder through the runner with the
    caller's recent folders; `SESSIONS_025`–`031`.
  - `@oppenheimer/web`: New session's Where chip (New worktree, Folder on
    host), the folder picker, Open terminal on a host in Settings, folder and
    terminal icons in the sidebar. The permission level opens on `auto` and is
    remembered.
  - `@oppenheimer/design-system-web`: `Composer` takes `allowEmpty`, so a
    blank terminal can start with no first task.

- fe61b51: Sharing a session follows the `ShareSession` design:
  one share per session
  at one address, `/s/<slug>`, for named people or anyone signed in; view, or
  write for named people for 24 hours at most. The Share dialog opens from a
  row's menu and the terminal's status line, and the guest page is one bar
  and the terminal. The share-link routes are replaced by
  `GET`/`PUT`/`DELETE /v1/sessions/{id}/share` and
  `PATCH /v1/sessions/{id}/share/people`; existing links are dropped. The
  design system gains `RadioGroupCard` (with `columns` on `RadioGroup`) and an
  `actions` slot on `SessionPaneHeader`.
- 341cafa: A session's terminal windows are a request and a reply, so the side pane's
  Terminal tab can list, open and close plain shells in a session's worktree
  (tmux windows 1 and up; window 0 is the agent) and attach to the one it opened.

  - `@oppenheimer/shared`: the link gains `session.windows.list` and the reply
    `session.windows` (`{ windows: [{ index, name }], opened? }`, the snapshot's
    window shape, now `sessionWindowSchema`), and the runner capability
    `session.windows.list`. `schemas/session-window` holds the API's shapes
    (`SessionTerminalWindow`, `SessionWindowsResponse`,
    `OpenedSessionWindowResponse`, `ClosedSessionWindowResponse`).
  - `@oppenheimer/runner`: names `session.windows.list` in its hello and answers
    `session.windows.list`, `session.window.open` and `session.window.close`
    with `session.windows`, the windows tmux lists after the command (the open's
    window as `opened`); refusals stay `command.failed`.
  - `@oppenheimer/api`: `GET /v1/sessions/:id/windows` (`sessions:read`),
    `POST /v1/sessions/:id/windows` and `DELETE /v1/sessions/:id/windows/:window`
    (`sessions:write`), owner only; `SESSIONS_056`–`SESSIONS_059`. Window
    commands are no longer remembered for the session's log: their refusal is
    the request's answer.
  - `@oppenheimer/api-client`: regenerated (`findSessionWindows`,
    `openSessionWindow`, `closeSessionWindow`).
  - `@oppenheimer/frontend-consumer`: `listWindows`, `openWindow` and
    `closeWindow` on the sessions service; `useSessionWindows`,
    `useOpenSessionWindow` and `useCloseSessionWindow`.

- 1f7f57b: Sessions: read a session's conversation, and message coding agents both ways.

  - `GET /v1/sessions/{id}/transcript` (`sessions:read`) reads what a session's
    agent said and did, a page at a time off its host over the new
    `transcript.read` / `transcript.page` link messages, with an opaque cursor,
    secrets redacted, and a `status` (`complete`, `partial`, `unsupported`,
    `unavailable`) and `reason` on every page. A cloud session's conversation
    is `unsupported` with its vendor's link. Bots get `read_session_transcript`,
    MCP a tool of the same name, and `opp` `sessions transcript`.
  - A Cursor cloud session takes a follow-up prompt (`send_to_session`,
    `POST /v1/sessions/{id}/prompt`) as a new run of its agent, on its
    launcher's key, only once its last run ended (`CLOUD_AGENTS_012` while
    Cursor says it is busy, `SESSIONS_050` for anyone but the launcher).
  - An agent's `runner sessions notify` wakes every bot that follows its
    session, once per notice, the words fenced as the agent's.

- ac71ace: A session can run a second coding agent in a window of its own worktree,
  beside the agent in window 0, not only a plain shell.

  - `@oppenheimer/shared`: `session.window.open` takes an optional `agent`, any
    catalog coding-agent id but `shell` (`windowAgentSchema`), with the optional
    `model`, `effort` and `permission` picked for it (the launch's bounds) and a
    first `prompt` (`session.create`'s bound, now the named `promptText`), and
    runners name the new capability `session.window.agent`.
    `schemas/session-window` adds `openSessionWindowBodySchema` (the launch
    schema plus `agent`) and `SessionWindowAgent`.
  - `@oppenheimer/runner`: names `session.window.agent` in its hello. An open with
    `agent` makes the window named by the agent's catalog id and launches the
    agent in it as window 0's is at create (folder trusted, executable held),
    with the model, effort and permission the open picked; each one not picked
    is the session's (its permission level always, its model and effort only for
    the session's own agent), and the first task as its trailing positional. A
    failed `tmux respawn-pane` names the window and no longer the command line,
    which carries the person's task. A launch that fails kills the window. `shell` and
    ids outside the catalog are refused.
  - `@oppenheimer/api`: `POST /v1/sessions/:id/windows` takes an optional body
    `{ agent?, model?, effort?, permission?, prompt? }`; no body is still a plain
    shell, and the launch fields and the prompt go to the host only with `agent`. A host whose runner lacks
    `session.window.agent` is refused with `SESSIONS_060`.
  - `@oppenheimer/api-client`: regenerated (`OpenSessionWindowRequest`).
  - `@oppenheimer/frontend-consumer`: **breaking for callers**:
    `useOpenSessionWindow().mutate` takes
    `{ sessionId, agent?, model?, effort?, permission?, prompt? }` instead of the session
    id; `openWindow(id, input?: OpenSessionWindowInput)` on the sessions
    service. The launch fields and the prompt are sent only with an agent that is
    not `shell`.
  - `@oppenheimer/translations`: `SESSIONS_060` in English and Spanish.

- 434eb38: The sessions sidebar keeps the live set whole and pages and searches the deleted sessions on the API. `GET /v1/sessions` takes `q`, matched against the session's name, its project's name and its checkouts' repositories, case-insensitive with `%`, `_` and `\` literal (a NUL is dropped, 200 characters at most). The console's new `useClosedSessions` reads `resolved=true` 25 at a time by cursor, with the API's total from the first page, and keeps the previous answer while a search is on its way; the sidebar draws it as a folded Deleted section below the projects, with Load more, Try again on a failed read or search, and the search's matches. `opp sessions list` and `list_sessions` ask for open sessions with `resolved=false`, which keeps the starting and failed ones `state=open` left out.
- b5a9490: Settings → About shows the version of the console and of the API it talks to. The API answers its version at `GET /health/version`.
- 1f8e6a7: Settings and a bot's home on its host agree: a Soul or Instructions save is written into the home between turns, and what a turn writes there comes back as the document's next revision.
- 61a94c0: Several accounts can be signed in on one device. A request names the account
  it acts as with `X-Oppenheimer-Account` (or `?account=` on a stream), chosen
  among the session cookies the browser holds, and is refused (`AUTH_003`,
  `AUTH_004`, `AUTH_005`) rather than served as another account.
  `GET /v1/auth/device-accounts`, `POST /v1/auth/device-accounts/sign-out` and
  `POST /v1/auth/device-accounts/sign-out-all` list the device's accounts and
  sign one or all of them out. GitHub sign-in shows its account chooser.
- d2df32e: Pick the session's device in the Simulator tab, and refresh it.

  - `@oppenheimer/shared`: `device.info` gains `devices` (each `serial`,
    `name`, `platform`, `free`; `DEVICE_CHOICES_MAX`), and the link gains
    `device.select`; the attach socket's `device` carries `devices` and takes
    `device.select` from the browser.
  - `@oppenheimer/runner`: a device attach looks at the host's devices afresh
    and lists them; `device.select` moves the session onto a free one,
    switches the screen on the same attachment and rewrites the agent's
    session note. A device another session holds is refused.
  - `@oppenheimer/api`: the relay passes `devices` through and forwards
    `device.select`, dropped from a read-only share.
  - `@oppenheimer/frontend-consumer`: `DeviceStream.select` and `refresh`;
    `DeviceChoice`.
  - `@oppenheimer/web`: the Simulator's device line is a picker when the host
    offers more than one, with Refresh beside it.
  - `@oppenheimer/translations`: `sessions.preview.device`, `deviceSearch`,
    `deviceEmpty`, `deviceTaken`, `refreshDevice` and `platform.*`.

- 75d050f: A bot's skills are files beside its chat: open one from the panel's Files tab,
  change it as one text with its name and what it is for on top, or write a new
  one. Who may run it, archiving and deleting are in the file's menu. A skill now
  has a `revision`, and `PATCH /bots/{id}/skills/{skillId}` takes the
  `baseRevision` a change was written on: over a newer one it answers
  `BOTS_058`, so a save from the file never replaces words you have not read. An
  accent in a skill's name is dropped, where it was a hyphen before. The panel lists
  every skill in use, not the first six.
- f8eda6e: Bots answer their owner on Telegram. A Telegram bot is bound to one of the
  owner's Oppenheimer bots (`PATCH /v1/telegram/accounts/:id`), and a one-time
  `t.me/<bot>?start=<code>` link (`POST /v1/telegram/accounts/:id/owner-link`)
  records the owner's Telegram account. Their messages in their direct chat
  start a turn of that bot in a conversation of its own (`bot_conversation`;
  `bot_turn` and `bot_message` gain `conversationId`, the console chat's being
  the bot's id), and the turn's answer is sent back as a reply. `/new` starts a
  fresh conversation, `/stop` stops the running turn, `/help` says how. Anyone
  else gets one fixed line a day and reaches no bot; groups are ignored. A bot
  that answers on a Telegram bot cannot be deleted (`BOTS_042`). Settings →
  Telegram gains an "Answers you" row: the bot that answers, and Link your
  Telegram.
- db4ae58: Bots can read and answer the chats of a Telegram bot the owner made with
  @BotFather, the way OpenClaw does it. The runner holds the bot's token on
  the host and long-polls the Bot API (no webhook, no public URL), pacing its
  sends to Telegram's limits and pausing on a `429`. `RUNNER_TELEGRAM=off`
  turns it off. The link gains the `telegram` capability and its `telegram.*`
  frames.

  The new `telegram` module keeps each bot (`telegram_account`, one per host)
  and the messages it receives (`telegram_message`, 90 days), behind
  `GET`/`POST /v1/telegram/accounts` and `DELETE /v1/telegram/accounts/:id`
  with the `telegram:read`/`telegram:write` scopes; the token crosses the
  control plane once and is never stored there. Bots get
  `list_telegram_accounts`, `list_telegram_chats`, `read_telegram_chat`,
  `search_telegram` and `send_telegram_message`, which asks unless the owner
  allowed it for that chat. Settings → Telegram connects and disconnects.

- 13374f0: A session's terminal can take a direct path to its host,
  behind the new
  `terminal_direct_path` release flag.

  - `@oppenheimer/runner`: answers a browser's WebRTC offer with pion and
    carries the attachment's bytes on one ordered `pty` data channel, at most
    eight per host; switches each direction at a byte offset; falls back to the
    link when the channel closes, with the tmux client repainted. The hello
    names `attachment.direct`.
  - `@oppenheimer/api`: the relay offers a direct path (with
    `RELAY_ICE_SERVERS`) to a runner that can answer, for a person the flag is
    on for, outside share links, and forwards the offer, answer, refusal and
    offsets.
  - `@oppenheimer/frontend-consumer`: the attach stream opens the data channel
    beside its socket when invited, switches at the offsets, follows a
    fallback, and stops trying after two failed channels; `onPath` says which
    path the bytes take.
  - `@oppenheimer/web`: the latency readout names the path.
  - `@oppenheimer/shared`: the signalling messages on both sockets, the
    `attachment.direct` capability and the `terminal_direct_path` flag.

- d5aeec3: The API shuts down cleanly on `SIGTERM` and `SIGINT`: it refuses new
  connections, finishes the requests it is answering for up to four seconds,
  delivers the outbox batch it holds, then closes its queues, Redis and Postgres,
  and exits after eight seconds whatever is left. `OutboxRelay.stop()` waits for
  the current batch and leaves the rest of the backlog pending. Bull Board shows
  every registered queue instead of 10 of 20. New shared readers for
  repositories: `uniqueViolationOf` and `foreignKeyViolationOf`
  (`@oppenheimer/backend-ddd/persistence`) name the constraint a refused write
  broke, and `escapeLike` (`@oppenheimer/backend-core`) escapes a `LIKE` term.
- 113edcb: The pull request queue is stored and paged in SQL. The open pull requests of
  the watched repositories are kept per workspace, current through GitHub's
  webhooks and a reconciling read every 5 minutes and on watch. `GET /v1/pulls`
  answers `{ data, meta }` a page at a time (`scope`, `lane`, `q`, `page`,
  `limit`), with each scope's and lane's count, a literal search, `syncedAt`,
  and `syncing` while a repository has not been read whole, in place of
  `items` and `filling`. The Inbox walks every page and says when the queue is
  still being read.
- f295579: The runner meters what every session's agent spends, read off its own
  transcript whether or not anyone is attached, and the API keeps it.

  - `@oppenheimer/shared`: the `usage.reported` session event and its payload
    (`usageReportedPayloadSchema`, `USAGE_REPORT_LIMITS`, `PLAN_LIMIT_WINDOWS`).
  - `@oppenheimer/runner`: Claude Code and Codex sessions report tokens per
    model, calls and failures per tool and the plan's 5-hour and weekly
    readings, as running totals, once a minute.
  - `@oppenheimer/api`: the `session_token_usage`, `session_tool_usage` and
    `plan_limit_sample` tables; usage reports are kept there, checked against
    the host, and never written to the session's log.

- ec55a80: A session's whole conversation can be read: the transcript reads from its first turn with `from=start` (`read_session_transcript` for bots and MCP, `opp sessions transcript --from-start`), every page says with `hasEarlier` whether turns came before it, and `opp sessions transcript --all` reads it from the first turn to the last.
- cdbc3fc: The unattended-session Inbox reminder comes after ten minutes of quiet by
  default instead of thirty, and a deployment sets the number with
  `SESSION_UNATTENDED_AFTER_MINUTES` (whole minutes, 1 to 1440).

  - `@oppenheimer/api`: the sessions policy takes the threshold from config;
    `SessionIdleCheckScheduledDomainEvent` carries `quietSince` and the handler
    adds the threshold; a check staged under a lower threshold is rescheduled
    for the current due time instead of past it. `GET /health/capabilities`
    serves `session_unattended_after_minutes`, and a session's `unattended`
    carries `afterMinutes`.
  - `@oppenheimer/shared`: `SESSION_UNATTENDED_AFTER_MS` is removed;
    `ClientDeployment` gains `session_unattended_after_minutes`.
  - `@oppenheimer/web`, `@oppenheimer/frontend-consumer`,
    `@oppenheimer/translations`: the sidebar's Idle reminder and the Inbox card
    say the configured number, with plural forms.
  - `@oppenheimer/api-client`: regenerated.

- cc244a1: A session whose finished turn has sat unread for thirty minutes is now an Inbox item that asks you to move it forward, in place of the browser notification that reminded about it. Reply here on its card opens the session, streamed as on its page, to answer it without leaving the Inbox. A check in the sessions sidebar's filter menu, Remind me after 30 minutes unread, on by default and kept on the device, turns it off. A session's response now names its unread turn (`unreadReport`), which keys the item. A session muted from its row's menu is never listed as unattended.
- 2d187ed: Update a host's runner from the console: **Update runner** in a host card's
  menu on Settings → Hosts.

  - `@oppenheimer/api`: `POST /v1/hosts/{id}/update` sends `host.update` down
    the host's link, through the links module's registry, and answers `202`.
    A host with no live link is `HOSTS_008` (409).
  - `@oppenheimer/shared`: `host.update`'s `version` is optional. Absent, the
    runner installs the newest release on its channel and stays unpinned (a
    pinned host refuses); present, it pins, as before.
  - `@oppenheimer/runner`: the generated `HostUpdate` omits an empty `version`,
    and a versionless `host.update` respects a pin (`ApplyOptions.KeepPin`):
    it skips the safe window, but a pinned host refuses with `UPD_004`.
  - `@oppenheimer/api-client`: `updateHostRunner`.
  - `@oppenheimer/frontend-consumer`: `HostsRepository.updateRunner` and
    `useUpdateHostRunner`.
  - `@oppenheimer/web`: the menu item, off while the host is offline, opens a
    confirm (`UpdateRunnerDialog`) that says what the restart does; a
    `hostUpdateRequested` toast on success, and a refusal kept in the dialog.
  - `@oppenheimer/frontend-web`: `ConfirmDialog` takes `tone="primary"` for a
    confirm that loses nothing; `destructive` stays the default.
  - `@oppenheimer/translations`: `hosts.settings.updateRunner`, `updateTitle`,
    `updateDescription`, `updating`, `updateFailed` and
    `toasts.hostUpdateRequested`.
  - `@oppenheimer/docs`: `HOSTS_008` in the error catalog.

- f7fd8bc: Session titles and pull request briefs run on the workspace's choice.
  Settings → Model providers has a Titles & briefs tab: Automatic (the
  server's `LLM_*`, as before), one of the workspace's own bot providers and
  a model (its own credential, through a bot engine), or Off, which sends
  nothing.

  - `@oppenheimer/shared`: `utilityModelSettingsSchema`, `UTILITY_MODEL_CHOICES`, `UtilityModelSettingsDto`.
  - `@oppenheimer/api`: `utility_model_settings`, `GET` and `PUT /v1/utility-model`, and `UTILITY_LLM`, which the session namer and the brief now ask.
  - `@oppenheimer/frontend-consumer`: `useSuspenseUtilityModel`, `useUpdateUtilityModel`.

- 8da03fc: A visual can carry an `html` block, for what the typed blocks cannot draw: the agent's fragment runs in a sandboxed frame on `visuals.<preview domain>`, a static page the preview server serves with the network closed and only the console allowed to frame it. The console posts the fragment and its theme in and takes back only the page's height, its errors and links to open, which ask first. Without a preview domain, or with the `visual_html` flag off, the block shows its source, folded, and the bots' tool refuses it.
- a56308b: Voice is configured with the keys. Settings → Model providers lists Groq and
  ElevenLabs (voice only) beside the bot providers, and a Voice section picks,
  for the workspace, the speech-to-text provider and model, the voice-note
  provider, model and voice (OpenAI's set, or any ElevenLabs voice id), and the
  transcript polish's provider and model, or none. `GET`/`PUT /v1/voice/settings`
  hold the choices in `voice_settings`; dictation, WhatsApp voice notes heard and
  spoken, and the polish try the chosen provider first and the rest after it.
  Speech synthesis becomes a provider list like transcription, with the
  deployment's `VOICE_TTS_*` server last.
- 71df6d7: A bot's `web_fetch` takes an optional `find`: a word, id or short phrase matched as written in the whole page, answered as up to five passages with the heading above each, so a detail deep in a long page is found rather than cut off with the page's start. A fetch without it answers as before. Bots are told to check a search snippet on the page it points to, take each detail from the source responsible for it, cite it, and say what they could not confirm.
- 06b40ca: A linked WhatsApp number keeps the chats its owner allows besides their own,
  each with the bot that answers there. Stored and shown only: an allowed chat
  wakes no bot yet.

  - `@oppenheimer/api`: `GET`, `POST /v1/whatsapp/accounts/{id}/grants`,
    `PATCH` and `DELETE …/grants/{grantId}` (`WHATSAPP_015` to `WHATSAPP_018`).
    A bot's `allow_whatsapp_chat` and `revoke_whatsapp_chat`, offered only in
    the owner's console chat and their own WhatsApp chat, and
    `list_whatsapp_allowed_chats`. A bot that answers in an allowed chat is not
    deleted (`BOTS_043`). A tool can be kept to the owner’s own turns (`ownerOnlyOn`).
  - `@oppenheimer/api-client`: `findWhatsappChatGrants`, `allowWhatsappChat`,
    `updateWhatsappChatGrant` and `revokeWhatsappChat`.
  - `@oppenheimer/web`: Settings → WhatsApp → Allowed chats, under a number
    whose owner is confirmed: each group or person, who allowed it, the bot
    that answers there, and Remove.
  - `@oppenheimer/frontend-consumer`: `WhatsappChatGrantEntity`, and
    `WhatsappRepository.findGrants`, `answerChatAs` and `revokeGrant` with
    their hooks.
  - `@oppenheimer/translations`: `settings.whatsapp.allowed.*` and
    `errors.byCode.WHATSAPP_015` to `WHATSAPP_018`, in English and Spanish.
  - `@oppenheimer/shared`: `whatsappChatGrantSchema`,
    `allowWhatsappChatSchema`, `updateWhatsappChatGrantSchema`,
    `WHATSAPP_CHAT_KINDS` and `WHATSAPP_CHAT_GRANTS_MAX`.

- 07e5f9b: A WhatsApp number's chats are read a page at a time:
  `GET /v1/whatsapp/accounts/:id/chats` takes `tab`, `by`, `q`, `page` and
  `limit` (25 unless asked, 100 at most) and answers `{ data, meta }`, with the
  total and the counts the list draws in `meta.facets`. The chats are merged,
  searched and ordered in Postgres, so a number with more than 1,000 chats lists
  and routes every one of them; the reader's own chat is a row of the page
  (`isOwner`). Routing reads the chats it names by id. Settings → WhatsApp draws
  the API's page and counts, keeps the page on screen while the next loads, and
  offers Clear search and filter when nothing matches; a bot's Gateways lists the
  first 100 groups and people it answers with how many more, and Add chats
  searches the API. `WHATSAPP_CHAT_ROUTES_MAX` is gone.
- 3da961d: A WhatsApp number's Settings lists its groups and saved contacts before anyone writes: the runner reports them on connect and when a group is joined or renamed or the contacts change (the new `whatsapp.chats` frame), and the API keeps them per number (`whatsapp_known_chat`, up to 5,000, forgetting a chat not reported for 7 days). A group set to a bot now wakes it on every message with words, not only a mention or a reply, up to 120 turns an hour per group. People lists the owner first, fixed on the default bot; the "Answered by" filter is searchable and caps its height; the tab counts sit on their label's baseline, and `FacetSelect` takes `size="sm"` so a filter row stands at one height.
- 1e43031: Bots answer the groups and people a WhatsApp number allows. In an allowed group, a message that mentions the number or replies to one of its messages wakes the chat's bot; in an allowed person's chat, any message does. The chat's bot is the one chosen for it, else the number's default, and no one answers when the default is "None (doesn't answer)" and the chat has no bot of its own. Such a turn is a contact's turn (`bot_turn.contact`): no tools, none of the owner's memory, skills or hosts, and what the contact wrote fenced as untrusted, with at most 20 turns an hour per chat. Needs the runner that reports mentions and quoted senders.
- a573d78: A bot answering a WhatsApp group or a contact's chat can reply with a voice note where the owner lets `send_whatsapp_voice_note` run in that chat without asking and the workspace can speak. Before, such a turn had no tools, so its reply was always text, even when the bot's instructions asked for voice there. The turn is told it may mark its reply `[voice]`. Delivery checks the permission again, speaks the reply, and sends it as the only message, falling back to text when the reply is better read, too long, can't be spoken, or the host refused it.
- 62bef8b: Bots see WhatsApp images. The runner keeps each image's media key and path
  (never the image) for 48 hours, as it does a voice note's, and hands the
  image over when asked (`whatsapp.media.get` with `kind: "image"`, answered
  by `whatsapp.media` or `WA_005`–`WA_007`), behind the new `whatsapp.image`
  capability; one past a link frame is scaled down to a JPEG that fits. An
  image the owner sends, or a contact sends in a chat the number allows,
  queues the chat bot's turn as before, with its caption; when the turn
  starts, the API fetches the image and stores it as an image of the message,
  so the model is sent it and the chat shows it. One that cannot be fetched
  reaches the bot as `[image, could not be seen: …]`, so it can say why.
- 5b1c52a: Bots can read and write in the owner's WhatsApp, the way OpenClaw does it.
  The runner pairs a spare number as a WhatsApp linked device (a QR code
  scanned from the phone) and keeps its keys on the host; it is never shown
  online, syncs no history, sends no read receipts and keeps a send budget of
  its own. `RUNNER_WHATSAPP=off` turns it off. The link gains the `whatsapp`
  capability and its `whatsapp.*` frames.

  The new `whatsapp` module keeps each number (`whatsapp_account`, one per
  host) and the messages it sees (`whatsapp_message`, 90 days), behind
  `GET`/`POST /v1/whatsapp/accounts` and `DELETE /v1/whatsapp/accounts/:id`
  with the `whatsapp:read`/`whatsapp:write` scopes. Bots get
  `list_whatsapp_accounts`, `list_whatsapp_chats`, `read_whatsapp_chat`,
  `search_whatsapp` and `send_whatsapp_message`, which asks unless the owner
  allowed it for that chat. Settings → WhatsApp links, pairs and unlinks.

- 4ee069d: A linked WhatsApp number answers its owner.

  - `@oppenheimer/api`: `PATCH /v1/whatsapp/accounts/{id}` chooses the
    number's default bot. `POST …/owner` names the owner's own number, which
    the linked number sends a six-digit code to, and `POST …/owner/confirm`
    enters it: only its hash is kept, it lasts ten minutes and five wrong
    codes lock it (`WHATSAPP_011` to `WHATSAPP_014`). The confirmed owner's
    messages in their own chat wake the chat's bot, and its answer comes back
    quoting their message; "Name: …" switches the chat to the one bot of
    theirs with that name, and `/new`, `/stop` and `/help` work as plain
    text. Strangers, groups, the number's own messages and its chat with
    itself are stored and answered by nothing. The bots' answers to the owner
    do not count toward their 100 sends a day.
  - `@oppenheimer/api-client`: `updateWhatsappAccount`,
    `requestWhatsappOwner` and `confirmWhatsappOwner`; a WhatsApp account
    carries `answeringBotId`, `ownerNumber`, `ownerPendingNumber` and
    `ownerCodeExpiresAt`.
  - `@oppenheimer/translations`: `errors.byCode.WHATSAPP_011` to `WHATSAPP_014`.

- 4ee069d: Lay the ground for a bot answering its owner on WhatsApp,
  with Telegram answering exactly as before.

  - `@oppenheimer/api`: the `AnswerOnWhatsapp` migration gives a linked
    number its default bot (`answeringBotId`) and its owner's number and
    pending code, gives each stored WhatsApp message the order it was stored
    in (`seq`), the bot a "Name: …" switched to and whether it was the bot's
    reply, and lets a bot conversation and a turn be WhatsApp's. The pieces of
    bots-chat that were Telegram's now work for any channel: a channel's chat
    (`findChannelChat`), the conversation a message starts, Clear history,
    whether a turn can still answer, the turn-context line, an ask's answer,
    and one `deliver-channel-reply` job, which the worker also takes under the
    old `deliver-telegram-reply` name for one release. Deleting a bot that is
    a WhatsApp number's default answers `BOTS_043`.
  - `@oppenheimer/shared`: `whatsapp` is a turn origin (`BOT_CHANNEL_ORIGINS`,
    `isChannelOrigin`); the WhatsApp account carries `answeringBotId`,
    `ownerNumber`, `ownerPendingNumber` and `ownerCodeExpiresAt`, with the
    update, owner and confirm schemas; `whatsapp.send` takes an optional
    `replyTo` to quote, which an older runner ignores; `splitReplyText` cuts a
    reply for any channel.
  - `@oppenheimer/api-client`: `deleteBot` documents `BOTS_043`.
  - `@oppenheimer/translations`: `errors.byCode.BOTS_043`.
  - `@oppenheimer/runner`: the generated link vocabulary carries
    `whatsapp.send`'s `replyTo`, which the runner quotes from.

- 4ee069d: The confirmed owner's messages to their linked WhatsApp number wake the bot that answers the chat: one turn per stored message, in that chat's own conversation, however often it is delivered. A switch by name opens the named bot's conversation at the switch, `/new` starts a fresh one and `/stop` stops the chat's running turn. A bot the number's owner did not make is woken by nothing.
- f93932d: Who answers each WhatsApp chat, at the scale of dozens of groups and hundreds of people. Settings → WhatsApp → a number lists every chat it has seen in Groups and People tabs, with a search, a filter by who answers, a picker per chat (Not answered, the default bot, or a bot) and changes to many ticked chats at once; picking a bot allows the chat. A bot's settings gain Gateways: the WhatsApp chats it answers, Add chats and Remove, and the Telegram bots it answers on. New: `GET /v1/whatsapp/accounts/:id/chats` and `POST /v1/whatsapp/accounts/:id/routes` (session-only). A number allows up to 1,000 chats.
- edcc92d: Bots send WhatsApp voice notes: `send_whatsapp_voice_note` speaks a short text on the deployment's text-to-speech server (`VOICE_TTS_*`, optional) and the runner sends it as a playable push-to-talk note over the new `whatsapp.send.voice` frame (capability `whatsapp.voice.send`). It asks like a text, with the exact words and the chat on the card, and spends the same send budget.
- 90cf44b: Bots hear WhatsApp voice notes. The runner keeps each voice note's media key
  and path (never the audio) for 48 hours, reports how long it runs
  (`voiceSeconds`), and hands the audio over when asked (`whatsapp.media.get`,
  answered by `whatsapp.media` or `WA_005`–`WA_007`), behind the new
  `whatsapp.voice` capability. The owner's voice note queues their bot's turn
  at once, in order; when the turn starts, the API fetches the note, decodes
  the Ogg/Opus to WAV in process and hears it through the workspace's
  dictation providers, so the turn opens with what the note says, or why it
  could not be heard. The transcript is kept on
  the message, and the bot's WhatsApp reads show it.
- 3452269: Analytics' Work tab counts every task the range touches, not the first 2,000, and pages its open milestones on the API: `GET /v1/plan/analytics/milestones` answers one page of every open milestone, late first, with their total, and `GET /v1/plan/analytics` no longer sends `truncated`, `milestones` or `milestonesTruncated`, only `openMilestones`. The pager the Analytics tables use moves to the web kit as `ListPager`, with `listPageOf` and `useSearchPage`.

### Patch Changes

- a031cee: A bot answers in the language you write to it in, even when it remembers that you prefer another one. Ask for a language in the chat, or set one in its instructions, and it uses that instead.
- 7673d0a: A bot no longer stops answering when the database is away for a moment as it
  starts or ends a reply: for an hour it tries again, and goes on when the database
  is back.
- 9b51930: A bot duplicated while its source is deleted is no longer created without the
  source's tool decisions and rules: the copy is refused with `BOTS_001` and
  nothing is written. Creating a bot with a key whose bot was deleted meanwhile
  answers `BOTS_001` instead of a 500. A refused ChatGPT sign-in, Places or weather
  read keeps the failure under it on the error. Eight bot routes gained a
  description in the API reference.
- 834b299: A bot follows a one-off instruction ("keep it brief for today's meeting")
  without saving it as a preference, saves a standing one at the scope the
  person gave it (meeting briefs, not every reply), and lets a later explicit
  change replace it. The dream no longer turns a one-off into a preference or
  lets a newer inferred note undo what the person said. Prompts only; the new
  `pnpm eval:bot-memory-scope` checks the replies and the stored facts.
- 4a62711: A preview no longer loads forever when its host goes away while a page or a
  file is being sent: the browser's connection is cut too. A preview request for
  `//` is answered like any other path, no longer with a 502 and a logged error.
- 68c03d7: Two requests deleting the same account at once record one deletion event, not two.
- 082db1a: Scheduled mail goes out again for everybody when one person disconnects a Gmail
  account that still had mail waiting, and routines that watch a mailbox wake
  again. That mail is recorded as failed, and one that cannot be claimed no longer
  stops the others.
- bfb4d0d: Connecting a GitHub App installation now proves the authorizing person
  controls the installation's account, not only that GitHub lists it for them
  (GitHub lists an installation for anyone with access to one repository it
  covers).

  - `@oppenheimer/api`: a personal installation connects only for that same
    GitHub account, an organization's only for an active owner of it
    (`GET /user/memberships/orgs/{org}`, role `admin`), on a new connect, a
    refresh and a reconnect alike; anything else is `GITHUB_004` with a
    `detail` saying why. The organization check needs the App's Members: read
    organization permission; without it organization connects are refused.
  - `@oppenheimer/shared`: the bundled guide says who can connect an
    installation and what the Members permission is for.

- 2f74190: The API no longer sends Sentry an error when a person's own host is offline or does not answer in time. It is still logged, with its correlation id.
- 58a78a4: A long message written in a Claude Code session's chat is sent, where it could stay in the agent's prompt when the words and the Enter reached it together. Every message to Claude Code now goes as a bracketed paste, as it does to Codex and Antigravity.
- ab49674: An automation run whose cloud launch succeeded but was never recorded now ends up with its session, even when the automation was paused or deleted in between. Before, the run read as skipped while its agent kept working where nobody could see it. A paused or deleted automation starts nothing new this way: the agent is looked up at the vendor, never asked for again.
- 230e6c6: A host that signs in with an id that is not one is refused with 401 `HOSTS_005`,
  as with any other bad assertion. It got a 503 or a 500 before.
- 891e03b: A session whose agent CLI is not on the host no longer dies at launch. Its
  agent's window says the agent is missing and how to install it
  (`oppenheimer-runner agents install <name>` for an agent the runner installs
  on this platform), and a terminal opens beside it in the session's folder.
  Once the agent is installed (`runner agents ready` says so, which waits for
  an install or an update to finish), the window starts it with the session's
  own launch, its first task included. The window itself never holds a shell, so a
  prompt or a bot's message typed there is never run as a command. The same
  holds for a restart and for an agent opened in another window.

  The runner lists such a window with `agentMissing` and its install command,
  and the console draws it in place of the agent's terminal: what is missing,
  **Install** (which runs the command in a terminal of the side pane) and
  **Open terminal**, the command to copy, and a line that says the agent starts
  on its own. It gives way to the agent within seconds of the install. A window
  listing or a runner restart no longer forgets that a window is waiting, and
  the waiting window reaches the runner through its stable link, so an update
  in the meantime does not strand it.

- cb47283: A new session opens straight on its chat, with your message in place and one line under it that says what is happening ("Fetching the repository…", "Starting Claude Code…") until the agent answers. Before, it went through a list of steps, "Loading conversation" and "Nothing said yet" first. An agent with no chat, a cloud session and a blank terminal still open on the steps. The page's code also loads while you write, so there is no blank moment after Send.
- 20ea23e: Creating two roles with the same name at the same moment answers 409 `ROLE_002` for the second one, as it does when they come one after the other. It was an uncoded 500.
- 0f5c311: A session on a host you removed can be deleted, and its project archived. Before,
  the delete waited for a host that was no longer there. What the session left on
  that machine stays there.
- df52a30: A bot is told when a list of repositories or issues was cut short, so it no
  longer says that a repository past the first 10,000 does not exist. A repository
  past that point is found by its id: a bot can follow its pull requests, open and
  comment on its issues, and be asked for from a comment there.
- 02e59dd: Your GitHub connection is kept when GitHub is slow, down or limiting requests
  while its token is being renewed. That one review, merge or comment fails, and you
  can try again in a moment. You are asked to connect again
  only when GitHub refuses the stored token, it has expired, or the server can no
  longer open it.
- fa75eb8: Stopping a session holds when its host is offline or drops its connection. The stop is sent again when the host is back, so an agent no longer keeps working behind "Stopped", and a session stopped before its host started it does not start by itself: Restart starts it, with its first prompt. A session that reads stopped while its host still runs it goes back to running.
- cb32cb9: A GitHub token that opens more than the thousand repositories we read says so
  (`stoppedShort` on the token and on its page of repositories), and a refusal
  for a repository that may be past them names the limit.
- 2184875: A workspace that allows a WhatsApp chat for one named bot can be deleted, and so can
  its owner's account. Both answered 502 (`ORG_016`, `ADMIN_008`), because the chat's
  permission still held the bot. Deleting only that bot is still refused (`BOTS_043`).
- fa75eb8: People who sign up with GitHub or Google under a one-word name can use their account. It could not be read without a last name, so starting a session and everything else that looks up the account failed.
- 6969038: `@oppenheimer/agents-sdk`: one turn of an agent as a package of its own, for a
  browser or Node, with no dependency. It holds the engine that was
  `@oppenheimer/backend-engine`, `runBotTurn`, the loop guard and the redaction. A
  host can hand in a `model` of its own in place of an account, so a page needs no
  provider key; `./adapter` is the kit for writing another engine.
  `@oppenheimer/backend-agents/sdk` re-exports it under the names and shapes it
  had. `runTool` starts no tool on a signal
  already aborted. What a bot's turn does in the API is unchanged.
- e99352e: Bots and session agents now show a visual on their own when their answer compares figures, follows a trend or shows progress, instead of writing a table of numbers: the tools said "use it only when", and an eval of both (`scripts/evals/agentic-ui/`) found neither ever drew one unasked. The runner's `show_visual` also says what a metric's `delta` and a block's `format` take, which session agents got wrong.
- 7daf5b3: A message sent to an Antigravity session reaches agy again. agy reads an Enter
  that comes within 10 ms of typed keys as a newline inside a paste, and the
  relay and the network could hand a message's words and its Enter over
  together, so the message sat in agy's prompt unsent. Every message to agy now
  goes as a bracketed paste, a single line too: from the console's chat, the
  phone's, and a prompt or wake the API types (`opp`, MCP, bots), as the runner
  already did (`input.bracketed` in the agent catalog, read through
  `bracketedOf`). A paste's end inside a message is dropped, so the paste ends
  where the words do. The phone's chat also empties ZCode's prompt first now, as
  the console's does.
- c755978: Nobody can choose an account's id on `/api/auth/admin/create-user` or
  `/api/auth/admin/update-user`: a call that sends `data.id` is refused with 400
  `ACCOUNT_ID_NOT_SETTABLE`. An `admin` could make an account under the id of a
  deleted break-glass superadmin that `BETTER_AUTH_ADMIN_USER_IDS` still named, and
  so become a superadmin.
- 0707855: Only a superadmin can change a superadmin's account. An `admin` who deletes, bans
  or renames one, sets its password, email or assigned roles, or ends its sessions
  is refused: `ADMIN_010` on `/v1/admin`, `USER_005` on `/v1/users/{id}`, and 403 on
  `/api/auth/admin`, whose list of a superadmin's sessions, tokens included, is
  refused too. An `admin` could set a superadmin's password and sign in
  as them. What an `admin` may do to every other account is unchanged.
- e3839f4: What a superadmin may do comes from the `superadmin` role alone, and only a
  superadmin can edit that role; an `admin` is refused with `ROLE_009`. A rule that
  denies beats every allow, and superadmins hold `user` and `owner` like everybody
  else, so an `admin` could take the whole API from every superadmin with one
  request to any of the three.
- 0a67b57: `DELETE /v1/admin/users/{id}` deletes an account the way `DELETE /v1/users/{id}`
  does: its automations, hosts, sessions, projects and workspace first, the account
  and its sign-ins last, in one write. It used to answer 502 for a person who had
  started a session or connected GitHub, and leave their account with nobody able
  to sign in to it. No account delete takes a workspace that somebody else owns too.
  An account that such a workspace still names (a session they started or that
  ran on their host, a GitHub installation they connected) is refused with `USER_004` before anything goes, where
  the delete used to stop after the rest was erased. `POST /api/auth/admin/remove-user`
  answers 404: it had the same fault.
- 9c64c4a: A bot asked on GitHub knows its owner by their GitHub account instead of its login, so a renamed account keeps asking. An owner known only through the App on their personal account, with no connected account and no token of their own, has to connect GitHub again before their bots answer there, on a deployment with `GITHUB_USER_TOKEN_KEY` set.
- 56d4948: `DELETE /v1/organizations/{id}` deletes an organization whole or not at all. One
  that still held sessions was refused with 502 `ORG_016` after its members and
  invitations were already gone, so its owner could not open it again. It now answers
  409 `ORG_017`, and the organization, its members, its invitations and the caller's
  selected organization stay as they were.
- 24f0894: What the API answers is described by Zod schemas in the new `@oppenheimer/api-contracts`, one folder for each module, and the response classes, the OpenAPI document and the generated client come from them. `sessions` and `bots-chat` still have hand-written classes. The generated client's types do not change; the document gains the patterns of ids and instants, the bounds of integers and the `date` format of a calendar day. `@oppenheimer/shared/schemas/scalars` is a public path, and `PULL_REQUEST_MERGE_BLOCKERS`, `AUTOMATION_STATUSES` and `TOOL_RANKED_ROWS` are exported.
- 14ede04: Build the API image again: declare `@types/body-parser`, which the GitHub webhook's raw parser imports.
- 26eb8d9: A GitHub comment you approve on a bot's card is sent at most once. Before, a worker that stopped after GitHub took the comment and before the result was saved posted it again on the queue's retry. The comment is now claimed on the approval before it is sent (a new nullable column on `bot_approval`), so a retry never sends it again. When nobody can tell whether GitHub took it, the card ends as failed and says the comment may already be there, and the bot is told to look before it asks you to post it. Two approvals of the same words still post two comments.
- 9752641: Artifacts' gallery narrows and deletes in place: a filter row (search over
  titles, Bot, Kind, Sharing, Clear) kept in the address, a Delete on each
  card's hover, asked first, and a checkbox per card with a selection bar that
  deletes the picked cards. `ArtifactCard` takes `select`, `selected`,
  `selecting` and `action`.
  `useDeleteArtifactInBatch` deletes one of a bulk delete without reading the
  list after each, and `DELETE /v1/artifacts/:id` takes 250 a minute, so a
  workspace's 200 fit in one go.
  `BulkDeleteBar` and `useMultiSelection`'s `check` and `clickCard` are the bulk
  selection Projects and Artifacts share; the bar's labels are `common.selection`.
- d380aed: Handlers, listeners and jobs of automations and GitHub read the time from the injected
  `Clock` and hand that instant on: to an automation, its revisions, its triggers, its runs, a routine's
  webhook URL and a GitHub installation, for when each was made and last changed. A run
  refused at launch, and the pause that follows, are dated by when the refusal came back.
  A run listed with no creation time is an error, no longer a run of 1970.
- 8256b16: An approved call's lines keep their stage when the chat is read back. The
  stored-message read dropped `stage`, so the line over the bot's report read
  "You approved: …" a second time instead of "Done: …", the chat never drew
  the call as running, and the turn a yes opens was not run as the short
  "on it" turn.
- dfd07de: Settings → Skills lists the skills Oppenheimer gives every bot (`oppenheimer`
  and `recap`) in a read-only "Built in" group under the bot's own, so a bot
  saying it used one points at something the person can find. A view opens
  each one's instructions; there is no edit or delete. The words moved to
  `@oppenheimer/shared` (`BOT_BUILT_IN_SKILL_TEXTS`), which the API reads too.
- f110ea2: A goal no longer stops when one of its turns reaches the 4-minute limit for
  one turn. That turn is reviewed like
  one that completed, and the next continuation picks its work up on a fresh
  clock, told its last turn ran out of time and to take a smaller step. Any
  other failure, and a person's Stop, still stop the goal.
- 8d6295f: `keysetCursorOf` takes a `key` check, and the package exports `isPrintedTimestamptz`, so every keyset list validates its cursor the same way. A bot's approvals and follow-ups build their cursor on it, with `*` as the scope for every status, instead of a copy of its own; a forged key such as the 31st of February is now refused as a 400 there too.
- b5aae95: A bot's requests stay cacheable from turn to turn.
  A bot on GPT and Grok read 1% of
  its input from the provider's prompt cache.

  - `@oppenheimer/backend-agents`: `BotTurnRequest.cacheKey`, a stable id for
    the conversation a turn continues. The OpenAI engine sends it as the
    request's `prompt_cache_key`, so OpenAI, ChatGPT's backend and xAI send a
    turn's steps and the next turn to the server that holds the prefix.
  - `@oppenheimer/backend-agents`: `BotCompletionRequest` takes `cacheKey` too.
  - `@oppenheimer/api`: a turn names its bot as its cache key, a subagent its
    turn and place (`<turn>:subagent:<n>`), and a call outside a turn its bot
    and purpose (`<bot>:summary`, `<bot>:goal_review`, `<bot>:rule_review`).
    A turn's history loses the oldest messages a block of about 6,000 tokens
    at a time, cut from the oldest forward, so it starts where the last
    turn's did until a whole block no longer fits, instead of losing one
    message every turn.

- 28a4bc6: A bot's routine runs and wakes no longer reach a provider that just refused
  the account (out of quota or credit, or a refused key): for an hour after
  such a failure they end without running, so the chat shows one failure card
  instead of one per run. A person's message always runs.
- 383bd40: A bot researches before it starts a session. Its prompt and `start_session`'s
  description now say to answer from its own tools, web search and `web_fetch`
  when they can, and to start a session only for work that needs a shell or a
  checkout (changing code, running tests, reproducing a failure) or when the
  person asks for one.
- a95f547: Bots: `stop_session` and `close_session` share one path (look up the session, refuse one the tool may not touch, run the sessions' own command, answer done or waiting on the host), and the rule that a bot closes only a bot's session is a named policy. A cloud session's close now answers that it is closed rather than that it waits on a host, a stop to an offline host says it did not arrive and is not sent again, and the refusal reads "an automation session".
- 4b17f2b: Bots: a per-turn budget on how much a turn reads off its sessions, so a broad turn (a recap over a day's work) can no longer overflow the bot's own context. `read_session` and `read_session_transcript` now share one budget counted in the characters they return; once a turn has read about 300,000 of them it refuses further reads with a note to answer from what it has or read a narrower slice. Each page was already capped, but a turn that calls the two across dozens of large sessions piled the pages into context faster than autocompaction could shed them, until the provider refused the whole turn ("change the message or the model") and the work was lost. The budget spends a read to save the turn.
- b639f26: Bots: `start_session` holds its `task` to the session prompt's own bound (2 KiB, in bytes) and says so to the model, so a long brief is refused as the tool's input error, with the limit, before an approval card is raised. It used to accept 20,000 characters and then fail as "the session would be invalid (prompt)", naming a field the model never wrote; a rejected prompt is now named `task`.

  `@oppenheimer/shared` exports `fitsPromptBound`, the prompt's byte rule, which the DTO schema, the wire schema and the bot tool now share instead of each restating it.

- e2cab44: Bots: a turn in UTC reads its offset as `GMT+00:00` on every Node build, not `GMT` on some.
- b1aaefe: A bot's tool answer cut through an emoji no longer fails the turn on Grok. Cutting by length could leave half of an emoji (a lone surrogate). The SDK sent that half as a `\uD83D` escape, and xAI's API rejected the whole request with a 400 ("unexpected end of hex escape"). Tool cuts (`cut`, the web page and transcript limits) now keep whole characters, and `runTool` replaces any lone half with U+FFFD before the model reads it. A 400 that says the provider could not parse the request is now an `other` failure, not `refused`, so the chat no longer tells the person to change their message or model.
- 18e4a35: A bot turn no longer dies with "unsupported Unicode escape sequence" when a
  tool brings in text Postgres cannot store, such as an invoice PDF whose text
  layer holds NUL bytes (#728). The chat's messages drop NULs and replace lone
  surrogate halves before they are written (`storableText` and `storableJson` in
  `@oppenheimer/backend-core`), and `read_mail_attachment` cleans what it
  extracts. A call whose result is still refused fails that call alone, and the
  turn goes on; any other refused write ends the turn with the new failure kind
  `storage`, whose card says the fault is ours, not the model provider's.
- 43c98fd: A bot that hits a failed step steps back to what the step was for and tries another way before it reports. When a session it started fails because of the host it picked (the agent not signed in or not installed), it starts the task on another host that can run it, asking first under Approve for me, instead of only offering to.
- 7f18bbe: A bot turn that Claude Code ended because its context filled up (autocompact
  thrashing, the window's hard limit, a prompt still too long after compacting)
  no longer reads as "Anthropic refused this request … change the message or
  the model". It fails as the new kind `context`, and the chat says the context
  filled up, that the provider refused nothing, and to have the bot read less
  at once or split the request.
- ab912eb: A bot deleted while one of its turns runs no longer reports that turn as a
  storage failure. Deleting the bot deletes the turn with it, so the turn's
  next message was refused by Postgres (`FK_bot_message_turn`) and the turn
  was reported to Sentry as ours (`TurnStorageError`). The turn now stops
  there, unreported; any other write Postgres refuses is still `storage`.
- 970a60c: The bot turn SDK, `@oppenheimer/backend-agents/sdk`: `runBotTurn` runs one
  turn on Oppenheimer's own loop in any Node process, over ports the host owns
  (account, model, tools, steering, retry policy). The API runs its own-loop
  turns through it with one Nest adapter; what a turn reports is unchanged.
- aa9ebec: A new bot's welcome is a few warm sentences instead of a long list, a task asked in its first message is just done with no name question after it, and a name or job that matches one of your projects makes its suggestions about that project.
- fa75eb8: A bot no longer approves on its own a command in one of its sessions that throws work away (`git restore .`, `git stash drop`, `find … -exec rm`) or that cannot be read for what it does (a download piped into a shell, code passed inline to an interpreter, something run right after a download, a command whose start or end was cut off). It goes to the person.

  A command whose text did not reach the bot at all goes to the person too.

- b7e28db: Bots Chat reads the time from the injected `Clock` and hands that instant on: to a turn and
  its line in the ledger, its goal, loops and follow-ups, its cards, its memory's dream, its skills' curation
  and what its tools tell the model. A tool call carries its clock. The stamps and claims that its
  repositories write in SQL stay the database's.
- a49682f: A bot's turn that you asked for before you set a new goal, or that was working toward the old one, no longer pauses, ends or replaces the new one, while what you say in the chat since still reaches it, and a bot asked to follow several things at once never follows more than its limit. What the chat keeps on a bot's row and in its memory is now written by the module that owns them.

  `update_bot` still says what became of every bot when one it changed is deleted
  before the answer: that one is named beside the rest, not the whole call failed.

- 14d7a3e: A new bot's first reply asks its name and job even after doing the work the message asked for, and suggests only jobs its tools can do.
- e338973: A new bot's SOUL.md is friendly and proactive, after OpenClaw's default, and its first chat asks the person what to call it.
- 87d0f96: Bots ask every turn what they learned about the person, for the general memory, and a new bot's greeting lists what it can do from the tools its turn offers.
- c955fcf: In a WhatsApp group, a bot reads the last messages to work out who each new line is for, answers only what is meant for it (it is named, someone follows up on what it said, or asks it something), and keeps out of the rest, sending nothing: people's chat with each other, a remark about it to the others, a correction aimed at someone else, a thanks that needs nothing back. Every line still wakes it. No runner release is needed.
- 6a8b6b9: A bot is told when GitHub gave it only part of a pull request's files, comments
  or activity, or of an issue's comments, and that the newest comments are the
  ones missing. A repository list that stopped at its limit no longer reads as a
  missing permission.
- 1f1e06d: A bot on Full access answers a session's destructive permission dialog on its own; on Approve for me it still asks on a card of its own. Every answer a bot gives a session now says why.
- 8278d9c: A bot on WhatsApp or Telegram texts like a person instead of a help desk:
  casual and warm in the person's language, an emoji when it fits, answering
  what they meant without quoting their words back, saying how a voice note
  reached it, or listing what it can and cannot do unless asked. A new bot's
  default soul carries the same line.
- d1262be: Every call the API makes to GitHub, Google, Cursor, Slack, ChatGPT sign-in,
  Google Places and the weather providers now has one deadline that covers the
  body, a cap on how much of it is read, and an in-flight slot held until it is
  in (`fetchUpstream`). An answer cut off half-way is the integration's own
  "unavailable" problem instead of a 500, a stopped bot turn leaves the queue
  without spending the provider's budget, and a `Retry-After` too large for a
  date no longer pauses an integration for good. A model provider's answer is
  bounded too, and a dropped connection reads as `network`.

  These clients, and the one `opp` and the MCP server call the API through, end a
  stalled answer at the deadline themselves: Node's `fetch` can let go of its
  abort signal once the headers are in.

  A cloud session's launch whose answer was lost is retried under the same agent
  id and picks up the agent Cursor already started, where each retry used to
  start another one. What cut an answer off is kept as the error's cause, so the
  log says whether it was the deadline or the connection; a logged error and its
  causes are bounded, and a value a database error quotes is left out. An automation run
  that already asked Cursor is launched again as it was then, though the
  automation was edited or moved to a host in between.

- 465d9c0: The cache no longer serves a value loaded before its key was invalidated by
  another replica: `del` leaves a stamp, and `getOrSet` stores a load only when
  the stamp has not changed since it began. `set` now requires its TTL in
  seconds, keys are built with `cacheKey<T>()` and carry the type they hold,
  `undefined` is refused instead of stored as a broken entry, and a
  counter's window no longer moves when its total comes back to the amount just
  added. New: `acquireLock` (freed only by
  its holder), `delIfEqual` and `setWithinLimit`. `issueSingleUseTicket` takes a
  key builder instead of a prefix.

  In the API: a session revoked while its copy is being refreshed stays revoked,
  uploads sent at once cannot pass the waiting-files cap together, two requests
  at once no longer spend one GitHub or ChatGPT refresh token, and a Redis outage no longer
  deletes a person's GitHub grant, fails a pull request read, or reports a merge
  GitHub made as failed. Stopping one bot turn no
  longer fails the weather forecast another turn is waiting for.

- b2c89c6: Naming a channel's owner is for a browser session only: `POST
/v1/telegram/accounts/:id/owner-link`, `POST /v1/whatsapp/accounts/:id/owner`
  and `…/owner/confirm` refuse every API token and OAuth grant (`TOKEN_006`),
  whatever its scopes, since the owner's line starts turns with the bot's full
  tools and memory.
- 2128771: A session chat's history says where it ends. The runner marks each batch of a history `more` until the one that reaches the transcript's end, `end`; the API relays it, and the console holds a first load until it is told, instead of guessing from the batches' size and pace. A chat full of screenshots, whose reads the runner slows making previews, is drawn once, at its end, not once per read on its way down.
- 74b1f8b: Close access holes found in a security review: adding a member needs a platform administrator, a token mints only within its own scopes and workspaces, a preview ticket no longer opens a terminal, a session cannot hide itself from Active sessions, and production refuses a placeholder or short `BETTER_AUTH_SECRET`.
- f6a81a2: Codex cloud sessions start on Codex's current cloud: in Codex's default
  environment with the repository, or in an environment id pasted from ChatGPT
  Settings → Codex Cloud. The environment picker no longer asks the host for a
  list of legacy environments (`GET /v1/hosts/:id/codex-environments` and its
  codes `SESSIONS_044`–`047` and `055` are gone); it offers Default and the id
  you paste. A host whose codex is not signed in to ChatGPT refuses the start
  with `SESS_022`.
- deed6ec: A cost stays the decimal text Postgres or the price table made it until a response sends it as a number; no response changes. `CostTally` gains `usdDecimal`, the same total as `usd` with every digit.
- ac41a71: `@oppenheimer/backend-ddd/paging` is the cursor contract on its own:
  `CursorCodec`, `keysetCursorOf`, `listCursorOf`, `isPrintedTimestamptz` and
  their types, with no TypeORM behind them. The API's nine cursor policies import
  it, so no domain file loads TypeORM through the package's root, and
  `backend-core` and `backend-error-reporting` take what they need from
  `/domain`, so requiring either no longer loads TypeORM. The root and
  `/persistence` export what they did, as the same bindings, and every cursor is
  encoded, decoded and refused as before.
- 4435b59: The API's descriptions no longer cite the design notes, which were removed from the repository.
- 468e614: The answers of `sessions` and `bots-chat` are Zod schemas in `@oppenheimer/api-contracts` too, so no response class is written by hand any more. The generated client does not change. `SESSION_AGENT_REPORT_PROGRESS_MAX` is exported from `@oppenheimer/shared`. `@oppenheimer/backend-core` no longer exports `PaginatedResponseDto` and `nullableEnum`, which only those classes used: a page is `pageSchema` from `@oppenheimer/api-contracts/common`.
- d484299: A bot written to from WhatsApp, Telegram, Slack or MCP reads times in your time zone, the one of your last message from the console or `opp`, instead of UTC. The card that approves a schedule names the zone. A routine already saved in UTC keeps it until you change it.
- b183f5a: An event listener that fails is delivered again wherever its effect matters: the security email of a newly paired host, the sessions and automations of a removed one, a routine's line in its bot's chat, the runs a GitHub event starts and the console's live refreshes used to be lost with the first failure. Every listener now says whether its failure is retried, and a check refuses one that does not.
- d8b6b7a: Costs are summed, divided and rounded as exact decimals through `@oppenheimer/math`: analytics, Stats, the Work tab, a turn's stored cost and `product_lookup`'s totals, so a half cent rounds up instead of falling to the float under it. `@oppenheimer/shared/decimal` is new, and `@oppenheimer/shared/pricing` gains `CostTally`. A turn whose reported cost rounds to $1,000,000 or more, which `numeric(12,6)` cannot hold, now ends with its cost not reported; the write that ended it used to fail. `currency` keeps every digit of an amount past 2^53 given as a string or a `bigint`, and a negative zero in a currency with no minor digits loses its minus sign (`¥0`).
- a4471d0: Filing or making a task in a milestone that is being moved follows it to its new
  project, and in one being deleted says it is not there, instead of answering a 500. A bot fixing a passage of a skill no longer writes over an edit saved at the
  same moment.
- d577bfe: fx, Vercel Labs' coding agent (`fx`), is an agent a session can run. It takes
  a model as a Vercel AI Gateway id (`spacexai/grok-4.7` by default), an effort
  with `--effort`, and the three permission levels as its own
  `--permission-mode ask|auto|full-access`; a stopped session reopens its
  conversation with `--continue`. The runner installs it from its GitHub
  release, checked against the release's `.sha256`, into `~/.local/bin`, and
  keeps it current with `fx upgrade`. Terminal only for now, with no chat view.
  Settings → Agents lists it, off on a fresh device, as Pi and Oh My Pi are.
- 9e38d81: GitHub webhook deliveries over 100 kB are accepted again: the webhook reads its body raw, up to GitHub's own 25 MB cap, and anything larger gets a 413. A client error that body-parser raises (413, 415, an aborted body) now keeps its status instead of turning into a 500 and an error report.
- 500ddd1: A Gmail routine is no longer handed old mail as new. The poll drops the history mark of every account it does not read, so an account watched again after a pause, a deleted routine or a revoked grant starts from now; a message Gmail received more than two days before the poll never wakes a routine; spam, trash and chats never do; and a routine watching for any mail wakes only on what arrives in the inbox, even when a query routine of the same account took a message from elsewhere (an `any` filter on `mail_received` requires the event's `inbox` attribute). The runs a rate limit refuses in one hour are one line in the bot's chat instead of one per run.
- b3270c8: Hardening from the pre-launch security review.

  - `@oppenheimer/api`: the preview cookie is `__Host-oppenheimer_preview`, so a
    sibling preview cannot plant one; every copy a request carries is tried, and
    every `Domain` is taken off an app's `Set-Cookie` (a reader holding the old
    `__oppenheimer_preview` re-enters through a fresh ticket). A preview path
    with a control character opens the app's root. A token minted with an API
    token may not outlive it, or be accepted from addresses outside its IP
    allowlist (`TOKEN_002`). Production refuses the development database
    password.
  - `@oppenheimer/frontend-web`: `sanitizeRedirect` drops a path holding a
    control character or a backslash (`/\t/evil.example` read as `//evil.example`).
  - `@oppenheimer/web`: nginx's access log keeps no query string (and cuts the
    `Referer` at its `?`), and writes the token in a password-reset link's,
    a cloud file's and a routine webhook's path as `[redacted]`; `CSP_EXTRA_ORIGINS` is split into
    `CSP_CONNECT_ORIGINS` and `CSP_SCRIPT_ORIGINS`, and the old variable now
    widens `connect-src` only.
  - `@oppenheimer/runner`: `host.exec` refuses a bot folder (`home`) that is not
    one plain name (`EXEC_003`).

- 6d44b8d: A host with child sessions stays online. The runner no longer puts sessions
  it created for itself (`runner sessions run`, `runner sessions create`) on the
  link. Their 12-character ids are not UUIDs, so the control plane refused any
  hello that listed one, and the host stayed offline after every reconnect.
  Their events stay off the link too. Before, the control plane dropped those
  events without acking them, and the runner resent them every minute.

  The control plane now logs which fields of a refused hello or control frame
  failed, and why, instead of only how many.

- 00a8576: Handlers, listeners and jobs of hosts, the Inbox and projects read the time from the
  injected `Clock` and hand that instant on, to the row's `updatedAt` too. A host's rename
  or unpairing has one instant on its row and on its timeline.
- 85c11ad: Optimistic concurrency is the default write of an existing aggregate.
  `@oppenheimer/backend-ddd` adds `VersionedAggregateRoot` (the aggregate carries
  the version its row was loaded at), `writeVersioned` (one `UPDATE … WHERE id
AND version` that bumps it, or throws `VersionConflictException`,
  `GENERIC.VERSION_CONFLICT`), `TypeOrmRepositoryBase.saveVersioned` and
  `retryOnVersionConflict`. Hosts are the first module on it: a host gets a
  `version` column, a rename loaded before an unpair or an uninstall no longer
  writes `unpairedAt` back to null, and an unpair racing the machine's uninstall
  raises `HostUnpaired` and writes its timeline entry once. Rename retries once on
  a fresh read; unpair and uninstall find the host already unpaired and write
  nothing. Losing the retry too answers `HOSTS_009`.
- 2a5ca26: The API's hottest reads and writes ask Postgres for less: a bot's last context and provider, a host's free slots, a session's latest turn and title, a chat list and an MCP token refresh read a few pages instead of a whole history, and sweeps, the schedule tick, automation edits and WhatsApp chat routes write in one statement each. A change of who answers several WhatsApp chats now lands whole or not at all. `OutboxService.stageJobs` stages many jobs in bounded inserts.
- b70c1c2: Processing a delivery writes its events in bounded multi-row inserts (500 rows a statement) instead of one insert per workspace and event: 201 events fanned out to 3 workspaces go from 607 statements to 6, with the same rows, notifications and order.
- eb5ef2b: Text people type is stored as typed: `SanitizePipe` no longer removes `<…>` spans and stray angle brackets from request bodies, queries and route parameters, which changed passwords, tasks and messages to agents without a word. It now only drops the characters Postgres refuses (NUL, lone surrogate halves), which answered a 500, and leaves passwords untouched. `@KeepsMarkup()` is gone: every body keeps its markup.
- 3fdc2ce: `listCursorOf` is the keyset cursor of a list with no scope, built on `keysetCursorOf`: the scheduled mail and the facts about you use it instead of two copies of the same policy. The kit's `LoadMore` draws the foot of a list read a page at a time (Load more, pending, or the failure with Try again), and the scheduled mail, the facts about you and a bot's document history draw theirs with it.
- baf4c2c: One rate-limit type for both model stacks.

  - `@oppenheimer/backend-llm`: `LlmRateLimitError`, the `rate_limited`
    `LlmError` with `resetAt: Date | null`. `LlmError.resetAt` is gone (read it
    from the subclass), and `LlmError.provider`, `LlmService.provider` and
    `LlmCompletion.provider` are plain strings so a bot provider fits.
  - `@oppenheimer/backend-agents`: `BotEngine.complete` throws
    `LlmRateLimitError` where it threw `BotRateLimitError`, which is removed.
    `engineLlm(engine, binding)` puts a bot engine's completion behind
    `LlmService`.
  - `@oppenheimer/api`: voice's polish runs on one `LlmService` whichever stack
    answers (`POLISH_LLM`); the bot-summaries worker delays a job on
    `LlmRateLimitError`. No behaviour changes.

- f1884d9: Better Auth's own organization writes (`/api/auth/organization/*`: the roster, invitations, teams, and organization create, update and delete) now answer 404 to clients; the `/v1` façade is the one door. Accepting an invitation needs a verified email, and accepting one again grants the member's current role instead of the invitation's. A member removed from an organization, or leaving it, has their API tokens pinned to it revoked, and such a token is refused as soon as its owner is no longer a member. The `admin` platform role no longer holds `set-role` (nor a `role` on create or update user); that is `superadmin`'s alone.
- 419d712: Changes to a WhatsApp number, a Telegram bot or a Slack app that land at once
  keep each other. Choosing who answers a WhatsApp chat no longer undoes the
  person's "stop", or the other way round; a host's report no longer puts back
  the label just typed; and new Slack credentials keep the owner linked meanwhile,
  and are not marked revoked by a call still failing on the old token. "It's me",
  after a WhatsApp owner moved to another phone, is no longer undone by the line
  telling them their messages are held. A number,
  chat or bot removed while a request about it runs is answered as not found
  (`WHATSAPP_001`, `WHATSAPP_016`, `TELEGRAM_001`) instead of an unexplained 500.
- 276f5f1: Bring back the Expo app for 0.5 as a shell drawn from the version-1 export's
  `Mobile.dc.html`, in native Liquid Glass on iOS 26.

  - `@oppenheimer/mobile`: the welcome screen (the portrait, Google, GitHub or
    email), email sign-in, password reset, and the console rail's five sections
    in its order (Sessions, Plan, Employees, Automations, Pull requests) in the
    system's tab bar, each saying it is coming; Account, a sheet from the
    avatar on every tab, shows who is signed in, light or dark, the language, and signs
    out. The whole auth flow: Create account (email or a provider), the
    workspace step (name and address, checked as typed) and Ready, with Terms
    and Privacy on Welcome opening the console's pages.
  - `@oppenheimer/frontend-mobile`: `AuthLayout` is the export's frame (large
    title under the native header, a footer); `BrandLogo`, `BrandGlyph` and
    `ThemeToggle` are gone; `TabScreen` and `TabPlaceholder` (the tab
    bar is expo-router's `NativeTabs`); `LanguageSwitcher` is a native select;
    the reset form checks the two passwords match in its schema, as the web
    does, and the live password checklist is gone; RevenueCat, Sentry,
    PostHog and remote config are dropped; i18n reads the `index.json`
    catalogs; tokens follow the console's palette.
  - `@oppenheimer/design-system-mobile`: `Glass` (Apple's `UIGlassEffect` on
    iOS 26, the system blur elsewhere); `Select` is now the platform's menu
    picker over `@expo/ui`, replacing the drawn rn-primitives select;
    `useDebouncedValue`; `Text` gains the export's
    `largeTitle`, `body`, `subhead`, `caption` and `overline` variants and a
    `tone` (`success` among them); `MobileRoot` runs on the npm `@gorhom` packages.
  - `@oppenheimer/translations`: `auth.login` gains `continueWithEmail`,
    `emailTitle` and `emailDescription`; `auth.register.phoneDescription`;
    `onboarding.flow.ready.onComputer` and `open`;
    `auth.forgotPassword.notReceived`, `common.error`, and `nav.account`,
    `nav.pullRequestsShort`; `common.comingToMobile`.
  - `@oppenheimer/api`: when `MOBILE_SCHEME` is set (opt-in, no default),
    Better Auth trusts `${MOBILE_SCHEME}://` and loads the Expo plugin, so the
    app's sign-in and reset links come back to it; a deployment that does not
    set it trusts no app scheme.

- d992017: The API's modules no longer import each other in circles: each relay adapter is
  bound by the module that owns its port, mail and Slack ask the inbound-events
  hub what routines watch, and grant principals are read through a repository.
  Nothing a client sees changes.
- d2644b5: Muse (Meta's Muse Code, `muse`) is an agent a session can run. It offers
  Muse Spark 1.3, Muse Spark 1.2 (its default) and Muse Ember 1.0, each with
  `--reasoning-effort` from minimal to ultra, and its three permission levels
  are `--approval-mode untrusted`, `--approval-mode on-request` and `--yolo`.
  `runner agents install muse` installs its launcher, refusing one whose
  response carries no checksum, and the launcher fetches the native binary
  against its release manifest's SHA-256 and keeps it current itself.

  Muse is off in Settings → Agents until switched on, terminal only, and takes
  no task on the command line: New session starts it without one, as it does
  the blank terminal, and the person types the first task in its terminal; a
  restarted session opens a fresh Muse; automations do not offer it, and a bot
  asked to start one is told to pick another agent.

- 235dccb: Admin failures are raised as named `AppError` subclasses (`AdminNotAllowedError`, `AdminUpstreamFailedError`, …), one per `AdminErrors` entry, including every Better Auth failure `invokeAdminApi` folds onto the catalog. Codes, statuses, problem documents, `upstreamCode` and causes are unchanged.
- 54b08af: Every entry of every error catalog now has a named `AppError` subclass (`SessionNotFoundError`, `GithubRateLimitedError`, …), built by the new shared `namedCatalogErrors`, and each module raises its own codes as those classes, including the ones it picks at run time: a session's refusal, a mapped GitHub status, a provider's rate limit, an upload's refusal. `requireFound`, `UpstreamLimiter` and `upstreamRateLimited` take a named class as well as a catalog entry. No code, status, title, detail, extension or problem document changes; logs and error reports name the class instead of `AppError`. Another module's code is still a plain `AppError`, so `error.code` stays what callers match on.
- a1bfde0: Creating and archiving a project raise named `AppError` subclasses (`ProjectNotFoundError`, `ProjectHasOpenSessionsError`, …), each built from its `ProjectErrors` entry by the shared `namedErrorClass`, which the admin errors now use too. Only those two slices raise the classes; every other path still raises the same codes as a plain `AppError`, so the code stays what callers match on. Codes, statuses, problem documents, details and the admin class names are unchanged.
- 03356bb: Every project command, lookup and query, the dictation and speech commands, the voice providers that need a model and a voice, and the calendar's commands and connect state raise named `AppError` subclasses (`ProjectInvalidRepositoriesError`, `VoiceSynthesisUnavailableError`, `CalendarGoogleGrantRefusedError`, …), each built from its catalog entry by the shared `namedErrorClass`. No code, status, title, detail or problem document changes, and other modules still match these failures by code.
- b7f64d5: A session that waits on you says so about a second sooner, and the bots that follow it are no longer woken by a block seen only in passing.
- 71e947e: The board's project and milestone filter is applied in one place for a column's page and the header counts, and where a written card goes in each column the client holds is decided by one pure step, `placementIn`, instead of a nest of flags in the loop that writes it.
- 5af3b45: `ClockModule` binds `Clock` for the whole application. Whatever
  needs the time in the API tokens module, and the nightly outbox purge, reads it
  from there once and hands that instant on, so a token's lifetime, its place under the limit and its
  issue time are of the same moment.
- cafbb53: One copy of each small helper that the API had written several times.

  - `@oppenheimer/shared/json`: `recordOf`, `listOf`, `textOf`, `parsedRecordOf` and `oneOf`, how JSON from outside is read.
  - `@oppenheimer/shared`: `knownScopes`, `oneLine`, `capitalised`, `escapeRegExp`, `lastFourOf` and `fillSlots`; `calendarDayIn` in `/time` and `TokenCounts` and `freshInputTokens` in `/tokens`.
  - `@oppenheimer/backend-core`: `secretBucket`, `ifMatchVersion`, `isUploadTooLarge` and `accountOfIdToken`.
  - `@oppenheimer/backend-ddd`: `describeError` is here now, and backend-core passes it on; a list's cursor whose key holds a NUL is refused for every list, also one that passes no `key` check.

- 64ce439: `keysetCursorOf(allowed, label)` in `@oppenheimer/backend-ddd` is a list's keyset cursor (`{ s, k, i }`, a uuid id, scoped by a sort or a status) with its two 400s; the sessions list and the Inbox reports use it, and a cursor issued for another scope now reads "`cursor` was issued for sort `name`; this request asks for sort `recent`" on both. `walkPages` in `@oppenheimer/frontend-core` walks a paged list up to a bound: the first page failing throws, a later one keeps what was read and says it stopped short, a repeated cursor ends the walk.
- 7edeffc: A bot keeps one pending conversation-summary job. Every turn that ended past
  the summary threshold used to add its own job, so a bot whose provider was
  rate-limiting held a pile of delayed folds that all woke at the reset and were
  refused again. The relay now adds `bot-summaries` jobs under BullMQ
  deduplication keyed by the bot (`onePendingPerAggregate` in `QueueModule`):
  one staged while a job waits or is delayed folds into it, and one staged while
  a job runs is kept and runs once after it.
- 0bfb90c: The queries of Analytics and of Plan's stats over a range of days compose `zonedDateRangeFields` with `dateRangeOfAtMost(maxDays)`, instead of writing the ends, the zone and the two checks each time. The calendar's take their ends from `dateRangeFields`, and the API still checks their range. `planStatsDays` is now `calendarDaysCovered` in `@oppenheimer/shared/time`. A period picked in Analytics or in the runs list is cut to its longest by one `lastCalendarDaysOf`. What each route accepts and refuses does not change; a request with a malformed day no longer gets the extra `from` error of the length check.
- 54fef6d: Organization membership changes undo cleanly, and a few edges are closed.

  - A role change is `MembershipAccessPolicy.reassign`: the new application role
    first, Better Auth's write second, and on a refusal the application roles
    held before are put back in the app's own store. The undo no longer needs
    the caller's permission, which an owner demoting themselves has just given
    up. A member that is not in the organization is `ORG_005`.
  - Undoing an accepted invitation reopens it first and leaves second
    (`InvitationRepositoryPort.reopen` / `markAccepted`), so a retry finds a
    pending invitation, and no failure leaves an accepted invitation with no
    membership.
  - The slug check reads Better Auth's `ORGANIZATION_SLUG_ALREADY_TAKEN` off the
    error itself; other codes that share the `ORG_002` entry are no longer read
    as "taken".
  - Creating an organization always takes its owner from the authenticated
    caller and always grants the owner role.
  - Revoking a membership never selects the organization being left as the
    session's fallback.

- 34d0416: A refusal from GitHub, Google or the sign-in library is described in our own
  words: theirs stay in the log and with the bots that act on them. Signing up or
  renaming an account through the sign-in routes directly refuses a name made only
  of spaces, as the forms do.
- c54e450: A comment or review by one of a session owner's own GitHub accounts no longer
  wakes their sessions that watch the pull request: the agent posts through `gh`
  as that account, so it was waking itself on its own comments. Matched on
  GitHub's user id, which inbound events now keep (`inbound_event.actorId`), so a
  renamed login neither brings the loop back nor silences whoever takes the old
  name.
- 1496a5f: Deleted sessions no longer come back. A close the host has not answered is folded onto the session (`closeRequest`, and the host's refusal as `closeRefusal`, both on the session response), and the runner's hello is sent every owed close again with the `acceptUnpushedWork` it was asked with, whether or not the host holds the session; a restart request supersedes it. The migration backfills sessions already stuck. The console keeps a row the API still owes a close as "Deleting…", shows one its host refused as "Not deleted" with the host's reason in the delete dialog, and uses the `host_offline` hint to stop watching a close nobody will answer. `SessionItem` gains a `status` word that stays in the age's place.
- 268d2a3: A platform admin, or anyone holding `manage all`, no longer reaches other
  people's hosts. A host belongs to a person and has no workspace key, so the
  access-scope bypass, which keeps a workspace boundary for every other resource,
  removed the owner filter entirely. A platform admin's own New session picker
  listed every user's machines on the deployment, and the same scoped read let
  them start a session on one, list its folders and its Codex environments.
  `applyAccessScope` no longer lets a bypass or an `'all'` grant widen a resource
  with no organization key: its rows are the caller's own and the ones granted by
  id. `canGrantScope` no longer lets a bypass or an `'all'` holder grant such a
  row. Only a row already granted by name can be passed on.
- 0b173cc: Qwen Code (`qwen`, `@qwen-code/qwen-code`) is an agent a session can run, with
  a Chat view. It offers Qwen3.8 Max (its default), Qwen4 Max, Qwen3.7 Plus and
  Qwen3.8 Flash, with Qwen3.7 Max under More models, and no effort level, which
  Qwen takes only as a setting. Its permission levels are `--approval-mode
default`, `auto` and `yolo`. The first task rides as
  `--prompt-interactive=<task>`, one word, so a task that starts with `-` is
  not read as a flag: the runner now replaces `<prompt>` inside a word. A
  restart reopens the session's conversation by id (`--resume <id>`) once Qwen
  has written it, which the runner checks, and before then starts it again
  under the same id (`--session-id <id>`), since `--resume <id>` exits until
  something has been said and `--continue` may open another Qwen's
  conversation in the same folder; where the runner cannot tell, it is
  `--continue`. A session takes no second Qwen window: its conversation
  would read as the one the session's Qwen moved to. The chat shows what the person typed, not
  the `@file` contents or hook context Qwen stores with it. Before a message is
  typed, the runner, the API and the console empty Qwen's prompt, which an Up
  arrow, a stopped turn or a rewind can leave holding text, with Ctrl+E,
  Meta+D and Ctrl+U, which its Rewind dialog does not read.

  `runner agents install qwen` installs it from npm (Node.js 22); the runner
  does not update it, and the guide says how to. The chat reads
  Qwen's conversation file under `~/.qwen/projects/` (or `$QWEN_HOME`), and in a
  worktree session follows the conversation Qwen moves to on a `/clear`. Qwen
  Code is off in Settings → Agents until switched on, and wears Qwen's mark.

- 959a1df: Logs say more with less. A request's line takes its level from its status
  (4xx `warn`, 5xx `error`) and carries the problem's `errorCode`; a
  successful health or readiness probe is not logged; every line's text is
  `msg`, never `message`; Nest's boot listing of modules and routes is at
  `debug` (`QuietBootLogger`); and the middleware routes are written as
  `{*splat}`, so Nest no longer warns about `/api/*` at every start. The
  console's nginx keeps its own healthcheck out of the access log and holds a
  request body up to 1 MiB in memory instead of warning about a temp file.
- 4f9afb3: Projects: a project can no longer be named or renamed "Unassigned" (`PROJECTS_009`); it listed as a second Unassigned group in the sidebar.
- ce53664: Every Spanish counted string has its `_many` form, so a count of a million shows text instead of a raw key, and the seed registers the team entities it was missing.
- 00ed9a4: Revoking an API token no longer puts its last use back to an earlier time, and
  two requests that revoke it at once keep the first time and announce it once.
- 724d104: Every route in the API document says what it does and names the errors its use
  case raises, and a route with a 403 of its own no longer hides the guards'. Fifteen routes that
  answer 201 said 200.
- 71d4e51: A bot's routine no longer wakes for a pull request its own session opened.
  A session opens its pull request and pushes with `gh` as the owner, so the
  check for our own App's events let them through, and a routine such as
  "review every new pull request" woke its bot to review its own work. If that
  turn started another session, it looped until the hourly cap.

  A session a bot starts now records that bot (`work_session.botId`). When a
  GitHub event names a branch (pull request opened, pushed, merged, a check, a
  review, a push), a routine whose bot started a session on that branch, a host
  session's checkout or a cloud session's run, records the run as skipped,
  `own_session_event`. A fork's pull request never counts as a bot's own. Other bots' routines and session
  automations still fire, and a bot following its own pull request with
  `watch_pull_request` still wakes.

- 30766fc: Two people saving different voice settings at once keep both choices, and
  changing only a task's due time no longer puts back a day somebody else moved
  it from.
- e7c1083: Messages a bot sends at the same moment on WhatsApp or Telegram can no longer
  pass the day's limit together, two changes to the automation limits saved at
  once are both kept, a name made only of spaces is refused, and an administrator
  can create an account again (`POST /v1/admin/users` answered 502).
- fe891c1: Sentry no longer reports each attempt of a queued job as its own unhandled
  issue. Sentry's NestJS SDK wraps every BullMQ `@Processor` and captured every
  throw from it: each attempt BullMQ retries, and each `DelayedError` or
  `RateLimitError` a worker throws to wait (OPPENHEIMER-API-5: four events from
  one bot summary job retrying through a provider overload). Those captures are
  dropped in `beforeSend`.

  A job that fails for good is still reported once, grouped by queue and job.
  That report is now made with a fresh error carrying the job error's name,
  message, stack and cause. Before, the SDK had already captured the worker's
  own error and skipped the report.

- 7094ed7: Sentry no longer receives what an error says. An exception's message, its
  causes', the event's and a breadcrumb's are withheld, since any of them can
  quote a prompt, a provider's answer or a key. So is free text in extras and
  breadcrumb data, a stack frame the SDK read out of a message, the query of a
  traced URL and the arguments of a traced Redis command (a queued job's
  data). The type, the stack, the tags and the correlation id still arrive;
  the message is in the API's log, on the failed job or on the bot's turn.

  The public answer of a failed ChatGPT sign-in, Slack or voice call no longer
  repeats the network error's own words. It says who could not be reached, and
  the log keeps the cause.

- 1c4f880: Revoking or replacing a pairing token while a machine redeems it no longer
  erases which host it paired, so that machine's retried registration still
  answers its host. Editing who a session is shared with writes only the people:
  it no longer brings back a share stopped at that moment, or undoes a narrowing
  of its access. Sharing answers `SESSIONS_021`, not a 500, when the share is
  stopped before the answer. Removing a host and waking the sessions that watch a
  pull request read them 500 at a time.
- 4c9f67c: `@oppenheimer/backend-core` gains `configKeySealer`, the one sealer every module
  that stores a secret binds to its own token, and `GoogleOAuthClient`, the Google
  grant (consent URL, code exchange, access tokens, revocation, every call through
  the integration's limiter) Gmail and the calendar now share. No behaviour
  changes: the sealed layout and every error code are as before.
- c131412: A one-time schedule on a day that does not exist (31 February, month 13) is
  refused, naming the date, instead of running on another day. A profile's first
  and last name can no longer be only spaces, and the spaces around them and
  around a host's name are dropped. A new bot whose name holds `$$`, `$&` or `$'`
  is told its name as it was typed. What was stored before still loads.
- 514fce1: Slack: a bot's answer arrives in one message up to 39,000 characters instead of being cut at 3,900; the owner's message carries a 👀 reaction from when its turn starts until its answer; people mentioned reach the bot by name rather than by id; images the owner shares (up to four) reach the bot as a console message's do; and secrets in what goes to Slack are sent as `[redacted]`. The app manifest also asks for `reactions:write`, `users:read` and `files:read`; an app made before works without them.
- 19393c7: Connecting a bot's Slack app twice at the same moment no longer answers one of them that the app is another bot's.
- b579bbe: Dictation and voice notes share one bounded transport. A transcription now reads its answer inside its limiter slot, stops at 1 MiB and cancels the rest instead of buffering whatever a server streams, and a body that stalls past the 60 s deadline answers `VOICE_006` instead of an unhandled 500. Each direction keeps its own deadline, cap, answer format, codes and refusal wording.
- 27828c6: A bot's voice note is decoded before it goes: Ogg/Opus that decodes to
  silence (its pages say nine seconds, its samples say nothing) is that
  text-to-speech provider failing (`VOICE_009`), and the next provider is
  tried, instead of a note that shows its length and plays nothing.
- bcc6c35: A bot's `start_session` that names no project_id and no folder is refused in
  the turn that made it, before any card, with the way to call again: the
  project id `create_project` or `list_projects` already answered, or the
  person asked when more than one project could fit. A repository given
  without its project says so by name. Nothing is looked up or picked for
  the call, and nothing starts until the retry names the project.
  `create_project`'s answer tells the bot to pass the new id as `project_id`.
- d11d683: Reading a stored file that is not there fails with `StoredFileMissingError` on both the local and the S3 back-end, and the local one no longer throws a Nest HTTP exception. An S3 bucket that does not exist is reported as the failure it is, instead of reading as a bot with no saved home.
- adcdcee: A completion that fails names the kind of failure (`BotCompletionError`), and a bot summary job whose provider refused the account (credit spent, key refused) ends without eight retries or an error report; the next turn past the threshold summarizes again.
- 8eeb663: A terminal whose host closed only its attachment (its keys queued up, a bug ended it, its tmux client died) attaches again by itself instead of staying dead until the page is reloaded. The runner says which it is (`attachment.closed` with `reattach`). When keys typed as it ended cannot be accounted for, what continues them without a second's pause is dropped with them, so a command never runs with a piece missing.
- 68c0bc4: Web pages, HTML mails, Office attachments and session transcripts are read in time and memory that grow with their length, whatever is in them. The files inside an Office attachment share one limit, and the text says where one was left out.
- 096c574: `Time`, `Duration` and `Clock` are also exported from
  `@oppenheimer/shared/time`, with no dependency, so the clients use them too;
  `@oppenheimer/backend-core` re-exports the same classes. Elapsed windows,
  deadlines, lifetimes and cutoffs are computed with them. A host's signed
  assertion whose `exp` or `iat` is past the range of a date is now refused
  (`HOSTS_005`) instead of passing the freshness check.
- 5239003: Two edits of one task, milestone, bot skill or memory fact made at the same moment both hold: a rename is no longer undone by a new priority, date, pin or tier saved alongside it, and dragging a task no longer unblocks one that was just marked blocked.
- 77a45ce: Linking two WhatsApp numbers, or two Telegram bots, on one host at the same
  moment no longer answers the second with an unexplained 500. It is answered as
  a link that came right after the first: the person's own number pairs again,
  and another person's is refused as taken (`WHATSAPP_006`, `TELEGRAM_006`).
- 871d6b8: Two edits of one project made at the same moment both hold: a rename is no longer undone by a new default agent, host or repository list saved alongside it.
- 5c404cf: Operational logs that were prose are structured records with a fixed message, built by typed builders beside what logs them. An account's address, a mail's recipient and subject, a request's query string, a model provider's answer and a database error's parameters no longer reach the log in production, and a mail refused for rate is reported once, by the worker that holds the queue. `backend-agents` exports `completionFailureOf`, the kind of a failed completion without its words; the outbox's `logger` option is handed typed events instead of strings. A record logged with a stack keeps its own text as the line's `msg`, with the stack under `err`; the stack had taken its place. A caught error is logged through `loggedError` and `loggedStack` (`backend-ddd`, also exported by `backend-core`): 500 characters of message and 8,000 of stack at most, a database error whose message can quote a value named by its SQLSTATE, and a model provider's failure by its kind. An error whose message quotes private text says what a log may hold in `logText()`, which `LlmError` and `BotCompletionError` do.
- 938b0de: Keys typed as a terminal's connection drops are no longer lost. The runner counts what each browser typed into the pane (`attachment.input.received`), and on reconnect the console sends exactly the rest: what the drop swallowed and what was typed until the terminal was back. All of it is sent or none: typing whose first key is older than 30 seconds is dropped, and so is what follows keys the runner cannot account for because it restarted or does not count. A paste over 64 KB no longer closes the terminal's connection.
- 433a27b: Internal code nothing called is gone from the API and the console, and four copies became one each: how a role write reads its actor and guards the admin role's full access, the writes a session's menu makes from its row and its tab, and what the two analytics breakdown tables say of a row and of project names that failed. No route, code, answer or screen changes.
- 962a9cc: `GET /v1/users` pages a total order: newest first, then by id descending for
  users created in the same instant, so walking the pages lists each user exactly
  once. Filters, search, counts and the response are unchanged.
- 724f8e6: A speech provider that refuses a dictation is logged with the status it answered and its content type, so a refusal from ChatGPT's dictation route says whether it was the route or something in front of it.
- 3c8e582: Connecting several accounts at the same moment no longer passes the limit of
  Google Calendars, Gmail accounts, Telegram bots or WhatsApp numbers a person may
  have, nor of chats a WhatsApp number may allow, and two Google Calendars never
  share a colour. Connecting the same Google account twice at once reconnects it
  instead of failing.
- 22b5c58: An API token pinned to an organization is revoked when the organization is
  deleted, by its owner or with the owner's account. It was already refused
  (`TOKEN_003`), but stayed listed as active and counted against the limit. The
  tokens of organizations deleted before this release are refused as before, and
  stay listed until their owner revokes them.

  A new organization's Unassigned project is owed on the outbox, so one whose
  creation fails is tried again; it may appear a moment after the organization. A
  GitHub or Slack webhook, or a bot's home, over its size limit answers
  `GENERIC.PAYLOAD_TOO_LARGE` with its 413, and the logs of readiness, the
  capabilities, email jobs, ticket sockets and upstream limits are fixed messages
  with what they are about in fields of their own.

- 8d57bf2: A host's IP address now leaves its timeline 90 days after the host was last seen
  on it (`RETENTION_HOST_NETWORK_DAYS`), as it already left the host's list of
  networks. The entry stays, with the place and the operator.

  Two runs of one automation set to queue no longer start together. What GitHub
  says moved on a pull request, and the notice that a session has gone quiet, now
  survive a restart of the API. One host, run or pull request that fails no longer
  holds back the others handled with it.

  A routine that watches a Gmail account whose id was sent in capitals now fires:
  it was accepted, and never did. One saved before this release starts to fire once
  it is saved again.

- 07f3f7e: Cancelling a bot's follow-up while it keeps changing answers 409 `GENERIC.VERSION_CONFLICT`, read it and try again, instead of a 500. The bots' routes document each failure they answer. A bot's wait on a session, and a turn on its host, last as long as they should when the server's clock is set meanwhile.
- 9ad264c: The API reference names more of the failures a client can meet on the Calendar,
  Gmail, Inbox, Slack and WhatsApp routes: a list's bad cursor or limit, an account,
  event, report or mark removed while its request ran, and WhatsApp's limit on owner
  codes.
  Their codes and statuses are the ones the routes already answered.

  A mail a bot sends, now or at its time, is recorded as failed only when nothing went
  out. One Gmail did not answer, or answered with a fault of its own, may have gone: it
  stays unconfirmed, so nobody sends it a second time. For a mail sent now the bot is told
  so (`MAIL_015`, not `MAIL_007`); a scheduled one is listed as never confirmed, and its
  message is no longer kept. The same holds when Gmail took
  it and saving that goes wrong, and the rest of a scheduled batch still goes.
  A Slack app made before its manifest asked for reactions or for reading channels stays
  connected when Slack refuses one of those. A refused token, or an app without the scope
  to post its answers, still marks it revoked.
  On a server whose `SLACK_TOKEN_KEY` was taken away, an app's events, answers and
  channel checks say so (`SLACK_003`, 503) instead of an internal error. Where the key was
  replaced they say that the app is not connected (`SLACK_001`, 404) until it is connected
  again.

- 84c03a7: The API reference names the failures that fourteen routes already answered with:
  a bad `cursor` on the paged lists of sessions, tokens, invitations, workspaces
  and flag segments, and the account, role, grant or token that is gone by the
  time it is read back. Fifteen more paged lists name `VALIDATION_FAILED` beside
  `GENERIC.ARGUMENT_INVALID`: what a `limit` or a filter out of range answers.

  Seven more routes name the 400 their query or body can get: a session's log and
  transcript, the automations, routines, runs and run history, and sending a bot a
  message.

  A GitHub token or a model provider key stored under a sealing key that was since
  replaced no longer answers a 500. Checking such a token answers `GITHUB_018`, and
  a read passes over it for another token of yours, or answers `GITHUB_023`; the token
  is left as it is. A bot's turn passes over such a key for the provider's next one, or
  fails with `BOTS_013`. A routine's run on a Slack message that was already waiting
  when the key was replaced is skipped and its routine paused as one that lost its access,
  instead of being tried again as a fault; no later message starts one until the app is
  connected again, and a paused routine is also turned back on by its owner.

- 46843f6: A session with a repository answers `updatedAt` as the moment it last changed.
  Before, every read answered the moment of the read. Renaming, stopping,
  restarting, closing, hiding or acknowledging the report of a session that was
  deleted meanwhile now answers `SESSIONS_001` (404) instead of a server error. A
  prompt sent to a session as it is stopped is refused instead of typed to nobody.
  One session deleted while the browser extension reports no longer drops the rest
  of its report. A task edited and moved in one request has every change
  logged under the project it moved to, which is where Analytics counts it. The wait for a cloud session's reply no longer changes
  with the server's clock. The API reference names more of the failures a
  request can meet: a cursor from another list, the rate limit, an archived or
  deleted project.
- b365b73: A bot that shows you an image from your mail no longer fails its turn when the
  file's long name is cut in the middle of an emoji.
- 9a07097: The API reference now says, for every field of an answer that can be null, when
  it is null: until the runner has reported, while nothing is set, once it ended.
  The answers themselves are the same.
  Confirming a WhatsApp owner and the owner links of Slack and Telegram say how long a code
  or a link lasts, and how many wrong codes lock it, in digits.
- cee9dee: Your reaction and a bot's, set on one message at the same moment, are both kept. Text
  cut to fit a card or a progress line no longer ends in half an emoji. A memory dream the
  provider refuses for good (no credit, a refused key, a model it no longer has) ends at
  once; it was asked for eight times. The API reference names the 400 `VALIDATION_FAILED`
  on every route whose body or query can be refused.
- ae0d61d: A flag segment edited by two admins at once keeps both changes, a deleted one stays deleted, and a second create of the same key is told it is taken. An Inbox refresh for a bot's approval and a routine's pause after its Slack app loses a channel are tried again when they fail, and a late one leaves alone a routine whose channel the app reads again. An automatic pause that loses to an edit is tried again instead of dropped. Reading many automations and summarizing a large plan no longer slow down with the square of their number, and Stats lists its projects in one order.
- 718613c: ZCode (`zcode`, Z.ai's coding agent) is an agent a session can run, as a
  proof of concept read off ZCode 4.0.0's source and not yet watched live. The
  runner probes `zcode` on PATH and starts its TUI with `--mode build|edit|yolo`
  for Ask, Auto and Full access. A restart opens a fresh ZCode: its
  `--continue` exits when nothing was saved yet. ZCode has no `--model` and takes
  no first task on its command line, so its sessions offer no model, the task is
  optional as a blank terminal's is, and the person types the first one in the
  terminal; a bot's `start_session` and `runner sessions run`, whose task is
  required, refuse it. The runner
  does not install it: Z.ai publishes desktop installers and no terminal
  release. Its screen manifest reads `esc to interrupt` as working and the
  approval dialog as waiting on the person. Off in New session's picker until
  switched on in Settings → Agents.

  ZCode has a chat view. ZCode keeps its conversations in one SQLite database
  (`~/.zcode/cli/db/db.sqlite`) in OpenCode's shapes, so the runner reads it
  read-only with OpenCode's chat follower, over a store that stands in for
  OpenCode's API, and leaves out the messages ZCode writes for the model alone.
  ZCode calls those tables an implementation detail: a release that moves them
  breaks the chat view until the reader follows.

- 3029900: A message the chat, a bot or another session types into ZCode no longer
  lands joined to ZCode's last prompt. ZCode recalls its last prompt into an
  empty input on an Up arrow (an approval dialog's, a wheel over the
  terminal), and what was typed next was sent after it. An agent's typed-input
  spelling can now name `clear` keys sent before a message; ZCode's is Ctrl+U,
  which empties its draft. The console's chat composer, the API's prompt typer
  (bots, wakes, `opp`) and the runner's `sessions tell` and child reports all
  send them; a message whose files were just pasted into the prompt does not
  clear them away.
- Updated dependencies [83ef7f6]
- Updated dependencies [414bd14]
- Updated dependencies [1c78fe2]
- Updated dependencies [5fb9f31]
- Updated dependencies [7673d0a]
- Updated dependencies [6bc01b2]
- Updated dependencies [9b85616]
- Updated dependencies [9f58718]
- Updated dependencies [14a6784]
- Updated dependencies [1fb0482]
- Updated dependencies [e21cc53]
- Updated dependencies [a735700]
- Updated dependencies [54dac16]
- Updated dependencies [f5221ca]
- Updated dependencies [3fa9fa1]
- Updated dependencies [53b5ffe]
- Updated dependencies [c07acf4]
- Updated dependencies [b295c27]
- Updated dependencies [8d6958c]
- Updated dependencies [68c03d7]
- Updated dependencies [bfb4d0d]
- Updated dependencies [01e7291]
- Updated dependencies [2f74190]
- Updated dependencies [8a61e25]
- Updated dependencies [d26797d]
- Updated dependencies [8f14f78]
- Updated dependencies [d11d683]
- Updated dependencies [58a78a4]
- Updated dependencies [53c25da]
- Updated dependencies [de6ee5d]
- Updated dependencies [891e03b]
- Updated dependencies [cb47283]
- Updated dependencies [404b018]
- Updated dependencies [00d1b78]
- Updated dependencies [61baeca]
- Updated dependencies [20a98b5]
- Updated dependencies [f2db654]
- Updated dependencies [fa75eb8]
- Updated dependencies [e711f5c]
- Updated dependencies [a602949]
- Updated dependencies [6969038]
- Updated dependencies [7daf5b3]
- Updated dependencies [e265d10]
- Updated dependencies [0707855]
- Updated dependencies [e3839f4]
- Updated dependencies [0a67b57]
- Updated dependencies [0df0362]
- Updated dependencies [24eaa09]
- Updated dependencies [56d4948]
- Updated dependencies [766277c]
- Updated dependencies [a357700]
- Updated dependencies [65239ad]
- Updated dependencies [4158d80]
- Updated dependencies [9cfd33b]
- Updated dependencies [891a1e9]
- Updated dependencies [a5ab145]
- Updated dependencies [24f0894]
- Updated dependencies [fd6277d]
- Updated dependencies [b86a73d]
- Updated dependencies [27932b3]
- Updated dependencies [f514a3d]
- Updated dependencies [4893e54]
- Updated dependencies [9752641]
- Updated dependencies [db4efe1]
- Updated dependencies [164e75c]
- Updated dependencies [0594e44]
- Updated dependencies [566f850]
- Updated dependencies [e4aeb91]
- Updated dependencies [da6ebf3]
- Updated dependencies [7b5c7b3]
- Updated dependencies [c9aa79c]
- Updated dependencies [7b0e91d]
- Updated dependencies [1d57cbf]
- Updated dependencies [43193e4]
- Updated dependencies [6548ae9]
- Updated dependencies [a2d35a8]
- Updated dependencies [dfd07de]
- Updated dependencies [e75f5fd]
- Updated dependencies [bb76bed]
- Updated dependencies [1df2b19]
- Updated dependencies [7944eae]
- Updated dependencies [2df8f16]
- Updated dependencies [172b7ab]
- Updated dependencies [db21b92]
- Updated dependencies [0afebbf]
- Updated dependencies [4c75b47]
- Updated dependencies [344ce8c]
- Updated dependencies [d314623]
- Updated dependencies [d5d4fd4]
- Updated dependencies [c5c09d0]
- Updated dependencies [3b123c6]
- Updated dependencies [1819aa6]
- Updated dependencies [56e6932]
- Updated dependencies [8b5b8b6]
- Updated dependencies [8d6295f]
- Updated dependencies [4d7fcfc]
- Updated dependencies [be15bdc]
- Updated dependencies [38ffaaf]
- Updated dependencies [e315b92]
- Updated dependencies [4fadd8f]
- Updated dependencies [b6576e2]
- Updated dependencies [a51a958]
- Updated dependencies [b5aae95]
- Updated dependencies [fb3681f]
- Updated dependencies [b283349]
- Updated dependencies [cfa236a]
- Updated dependencies [434deea]
- Updated dependencies [0d83e40]
- Updated dependencies [9ccced3]
- Updated dependencies [6568fab]
- Updated dependencies [a7c8731]
- Updated dependencies [c4b0995]
- Updated dependencies [f82be04]
- Updated dependencies [147ff65]
- Updated dependencies [be941d8]
- Updated dependencies [e7e56f8]
- Updated dependencies [b639f26]
- Updated dependencies [929db14]
- Updated dependencies [4faf606]
- Updated dependencies [9a541c0]
- Updated dependencies [4fb1e39]
- Updated dependencies [3d54930]
- Updated dependencies [8612fd8]
- Updated dependencies [b1aaefe]
- Updated dependencies [18e4a35]
- Updated dependencies [7f18bbe]
- Updated dependencies [970a60c]
- Updated dependencies [4201798]
- Updated dependencies [8fc6c25]
- Updated dependencies [39dbe36]
- Updated dependencies [f46ca03]
- Updated dependencies [12f7243]
- Updated dependencies [d2ff254]
- Updated dependencies [f1419bc]
- Updated dependencies [bd4e1af]
- Updated dependencies [201ee3a]
- Updated dependencies [502a40c]
- Updated dependencies [ac929fa]
- Updated dependencies [5dfebed]
- Updated dependencies [8f93026]
- Updated dependencies [e338973]
- Updated dependencies [87d0f96]
- Updated dependencies [39d9703]
- Updated dependencies [59809f9]
- Updated dependencies [060dabb]
- Updated dependencies [a23f236]
- Updated dependencies [e0047a2]
- Updated dependencies [f09b6b3]
- Updated dependencies [1b15199]
- Updated dependencies [8a083c9]
- Updated dependencies [3dbe5f1]
- Updated dependencies [24ca7aa]
- Updated dependencies [629ea1d]
- Updated dependencies [bc448db]
- Updated dependencies [581c202]
- Updated dependencies [c7a6f7a]
- Updated dependencies [6af341b]
- Updated dependencies [8278d9c]
- Updated dependencies [73ebf15]
- Updated dependencies [ad1c673]
- Updated dependencies [3ec2aec]
- Updated dependencies [fcb29f7]
- Updated dependencies [d1262be]
- Updated dependencies [465d9c0]
- Updated dependencies [0044013]
- Updated dependencies [300363e]
- Updated dependencies [0f9c3ca]
- Updated dependencies [5394ae9]
- Updated dependencies [d5ebd8d]
- Updated dependencies [419f41c]
- Updated dependencies [2fcdc50]
- Updated dependencies [2128771]
- Updated dependencies [e72f2cd]
- Updated dependencies [f93ffbe]
- Updated dependencies [8b529a9]
- Updated dependencies [aa1dc94]
- Updated dependencies [a88acd2]
- Updated dependencies [9ceba54]
- Updated dependencies [c11f8a3]
- Updated dependencies [d2cf8ef]
- Updated dependencies [8baff58]
- Updated dependencies [8fdb715]
- Updated dependencies [9f858e0]
- Updated dependencies [b39d40f]
- Updated dependencies [8d5efcd]
- Updated dependencies [2bcf3fd]
- Updated dependencies [e32a96e]
- Updated dependencies [33cb1d8]
- Updated dependencies [107990c]
- Updated dependencies [55acf65]
- Updated dependencies [3230edb]
- Updated dependencies [2660c56]
- Updated dependencies [f6a81a2]
- Updated dependencies [7a8851a]
- Updated dependencies [61f1092]
- Updated dependencies [dc67559]
- Updated dependencies [0fed04c]
- Updated dependencies [ca796db]
- Updated dependencies [6eb8d65]
- Updated dependencies [ea52fd0]
- Updated dependencies [deed6ec]
- Updated dependencies [ee06c2c]
- Updated dependencies [a592f1f]
- Updated dependencies [ec69b4a]
- Updated dependencies [afa7db7]
- Updated dependencies [ac41a71]
- Updated dependencies [b05c825]
- Updated dependencies [f6e53ad]
- Updated dependencies [0bc0a5b]
- Updated dependencies [bc588d1]
- Updated dependencies [3666563]
- Updated dependencies [defa0ce]
- Updated dependencies [d11d683]
- Updated dependencies [47e4398]
- Updated dependencies [fc246b3]
- Updated dependencies [b056766]
- Updated dependencies [3b73d6f]
- Updated dependencies [468e614]
- Updated dependencies [55074ef]
- Updated dependencies [aff2cca]
- Updated dependencies [281c31e]
- Updated dependencies [d8b6b7a]
- Updated dependencies [96a8a1b]
- Updated dependencies [9402a5a]
- Updated dependencies [acb27dc]
- Updated dependencies [17e4cd5]
- Updated dependencies [caa731f]
- Updated dependencies [d68e9c4]
- Updated dependencies [ca49751]
- Updated dependencies [4812698]
- Updated dependencies [d577bfe]
- Updated dependencies [f5b1118]
- Updated dependencies [bdc964b]
- Updated dependencies [9e38d81]
- Updated dependencies [5ea6f96]
- Updated dependencies [66dac20]
- Updated dependencies [500ddd1]
- Updated dependencies [7de52be]
- Updated dependencies [33cb1d8]
- Updated dependencies [ab9a6f4]
- Updated dependencies [3e1fa7d]
- Updated dependencies [aeeb48b]
- Updated dependencies [af020b8]
- Updated dependencies [666430d]
- Updated dependencies [291469b]
- Updated dependencies [fda123f]
- Updated dependencies [a74c86a]
- Updated dependencies [fcd2202]
- Updated dependencies [966de10]
- Updated dependencies [85c11ad]
- Updated dependencies [2a5ca26]
- Updated dependencies [48da240]
- Updated dependencies [1484bc6]
- Updated dependencies [02894e4]
- Updated dependencies [dd3acdd]
- Updated dependencies [cca8cfb]
- Updated dependencies [60fe272]
- Updated dependencies [25088d1]
- Updated dependencies [ce6374e]
- Updated dependencies [aac0c9c]
- Updated dependencies [50c9d05]
- Updated dependencies [7c0a70c]
- Updated dependencies [7c0a70c]
- Updated dependencies [c33abbe]
- Updated dependencies [35f32be]
- Updated dependencies [c63402e]
- Updated dependencies [eb5ef2b]
- Updated dependencies [3fdc2ce]
- Updated dependencies [baf4c2c]
- Updated dependencies [f308cb9]
- Updated dependencies [1704898]
- Updated dependencies [4bc2e95]
- Updated dependencies [2214b16]
- Updated dependencies [18eda7f]
- Updated dependencies [bdd804d]
- Updated dependencies [276f5f1]
- Updated dependencies [be38e84]
- Updated dependencies [00bcee3]
- Updated dependencies [fdefa41]
- Updated dependencies [2d90527]
- Updated dependencies [008609b]
- Updated dependencies [d2644b5]
- Updated dependencies [505cac2]
- Updated dependencies [54b08af]
- Updated dependencies [e7056a6]
- Updated dependencies [fa1a47b]
- Updated dependencies [6372a63]
- Updated dependencies [4e2dd1d]
- Updated dependencies [2e5879e]
- Updated dependencies [5af3b45]
- Updated dependencies [cafbb53]
- Updated dependencies [f3346cb]
- Updated dependencies [5a179b2]
- Updated dependencies [64ce439]
- Updated dependencies [0bfb90c]
- Updated dependencies [5ecd83f]
- Updated dependencies [5c1c275]
- Updated dependencies [bb8df3a]
- Updated dependencies [0ed584c]
- Updated dependencies [11265d7]
- Updated dependencies [74de34a]
- Updated dependencies [814aa6c]
- Updated dependencies [0287bff]
- Updated dependencies [5b48b5e]
- Updated dependencies [9b0c57f]
- Updated dependencies [6bb3a80]
- Updated dependencies [a3cf769]
- Updated dependencies [aeb2665]
- Updated dependencies [a3a780b]
- Updated dependencies [34d0416]
- Updated dependencies [1496a5f]
- Updated dependencies [749cf21]
- Updated dependencies [da6226c]
- Updated dependencies [268d2a3]
- Updated dependencies [3b5d381]
- Updated dependencies [2895d4f]
- Updated dependencies [a6d67d7]
- Updated dependencies [9871b11]
- Updated dependencies [bf71f50]
- Updated dependencies [250c8d6]
- Updated dependencies [0079b26]
- Updated dependencies [52c752f]
- Updated dependencies [67df985]
- Updated dependencies [5c8b948]
- Updated dependencies [0f2f802]
- Updated dependencies [52d7e8c]
- Updated dependencies [a80436f]
- Updated dependencies [fddc4ed]
- Updated dependencies [d07a798]
- Updated dependencies [146d7d1]
- Updated dependencies [d4606c6]
- Updated dependencies [0b173cc]
- Updated dependencies [1ee269e]
- Updated dependencies [cad5a92]
- Updated dependencies [0a0c8a4]
- Updated dependencies [50cbfa3]
- Updated dependencies [959a1df]
- Updated dependencies [4f9afb3]
- Updated dependencies [1dbae54]
- Updated dependencies [ce53664]
- Updated dependencies [6917f62]
- Updated dependencies [724d104]
- Updated dependencies [6168d0e]
- Updated dependencies [71d4e51]
- Updated dependencies [dee294e]
- Updated dependencies [8b772b8]
- Updated dependencies [30766fc]
- Updated dependencies [e7c1083]
- Updated dependencies [fe891c1]
- Updated dependencies [7094ed7]
- Updated dependencies [d69ddc4]
- Updated dependencies [cc7635b]
- Updated dependencies [e511fb2]
- Updated dependencies [ecf6d14]
- Updated dependencies [d687bfd]
- Updated dependencies [b3b6805]
- Updated dependencies [45604ff]
- Updated dependencies [d687bfd]
- Updated dependencies [aa92290]
- Updated dependencies [2c0fbb5]
- Updated dependencies [ea93480]
- Updated dependencies [11fa44a]
- Updated dependencies [c461e78]
- Updated dependencies [758963a]
- Updated dependencies [dd942da]
- Updated dependencies [45d642b]
- Updated dependencies [fe61b51]
- Updated dependencies [ec96195]
- Updated dependencies [341cafa]
- Updated dependencies [1f7f57b]
- Updated dependencies [ac71ace]
- Updated dependencies [a5e1979]
- Updated dependencies [434eb38]
- Updated dependencies [6125030]
- Updated dependencies [97f9547]
- Updated dependencies [d135b2d]
- Updated dependencies [04b0f76]
- Updated dependencies [b5a9490]
- Updated dependencies [1f8e6a7]
- Updated dependencies [c769d0d]
- Updated dependencies [f55647d]
- Updated dependencies [61a94c0]
- Updated dependencies [530d123]
- Updated dependencies [d7c0289]
- Updated dependencies [4c9f67c]
- Updated dependencies [c131412]
- Updated dependencies [92664dc]
- Updated dependencies [dd40ea3]
- Updated dependencies [1fcf738]
- Updated dependencies [d2df32e]
- Updated dependencies [55f82ea]
- Updated dependencies [a58c432]
- Updated dependencies [75d050f]
- Updated dependencies [514fce1]
- Updated dependencies [db80935]
- Updated dependencies [4189871]
- Updated dependencies [15fa91e]
- Updated dependencies [0f41df1]
- Updated dependencies [c8c4f9b]
- Updated dependencies [35a2fe2]
- Updated dependencies [d11d683]
- Updated dependencies [adcdcee]
- Updated dependencies [f8eda6e]
- Updated dependencies [db4ae58]
- Updated dependencies [1062c57]
- Updated dependencies [13374f0]
- Updated dependencies [a68c88c]
- Updated dependencies [8eeb663]
- Updated dependencies [68c0bc4]
- Updated dependencies [d5aeec3]
- Updated dependencies [113edcb]
- Updated dependencies [f295579]
- Updated dependencies [5c66912]
- Updated dependencies [096c574]
- Updated dependencies [a69aa94]
- Updated dependencies [ec55a80]
- Updated dependencies [5c404cf]
- Updated dependencies [938b0de]
- Updated dependencies [cdbc3fc]
- Updated dependencies [cc244a1]
- Updated dependencies [828d404]
- Updated dependencies [5aab64b]
- Updated dependencies [3f04f21]
- Updated dependencies [2d187ed]
- Updated dependencies [f7fd8bc]
- Updated dependencies [8da03fc]
- Updated dependencies [8fef0a2]
- Updated dependencies [a56308b]
- Updated dependencies [22b5c58]
- Updated dependencies [8d57bf2]
- Updated dependencies [06b40ca]
- Updated dependencies [07e5f9b]
- Updated dependencies [3da961d]
- Updated dependencies [a573d78]
- Updated dependencies [62bef8b]
- Updated dependencies [5b1c52a]
- Updated dependencies [2f80e64]
- Updated dependencies [4ee069d]
- Updated dependencies [1af8fa3]
- Updated dependencies [4ee069d]
- Updated dependencies [edcc92d]
- Updated dependencies [90cf44b]
- Updated dependencies [27f034a]
- Updated dependencies [d69151d]
- Updated dependencies [3452269]
- Updated dependencies [ae0d61d]
- Updated dependencies [718613c]
- Updated dependencies [3029900]
- Updated dependencies [8cbfa3c]
  - @oppenheimer/translations@0.4.0
  - @oppenheimer/shared@0.4.0
  - @oppenheimer/backend-agents@0.1.0
  - @oppenheimer/backend-ddd@0.4.0
  - @oppenheimer/api-contracts@0.2.0
  - @oppenheimer/backend-core@0.4.0
  - @oppenheimer/backend-i18n@0.2.0
  - @oppenheimer/backend-storage@0.3.0
  - @oppenheimer/backend-llm@0.3.0
  - @oppenheimer/backend-cache@0.3.0
  - @oppenheimer/backend-error-reporting@0.2.0
  - @oppenheimer/backend-email@0.3.1
  - @oppenheimer/backend-authz@0.2.1
  - @oppenheimer/auth@0.3.0
  - @oppenheimer/env@0.2.0
  - @oppenheimer/math@0.1.0

## 0.3.0

### Minor Changes

- 951a622: `GET /v1/access-grants` is paginated, and the scope resolver's grant lookup is
  one statement shape.

  - **Breaking response shape:** `GET /v1/access-grants` returned every grant in
    the organization as a bare array. It now takes `page` and `limit` (default
    20, at most 100) and answers `{ data, meta }` like the other paginated lists
    (`PaginatedAccessGrantsResponseDto`), newest first. No first-party client
    called it; an API-token script reading the array needs to read `data` and
    follow `meta.totalPages`.
  - `findActiveForPrincipals` passes the principals as two arrays through
    `unnest`, so the SQL text no longer changes with how many teams and roles a
    user has (one plan-cache and `pg_stat_statements` entry), and it still reads
    through `IDX_access_grant_lookup`.

- ed28ce2: A runner's refusal of a session command is recorded on the session's log, so a start the host refuses fails instead of staying `starting`; adding a second repository to a session is `SESSIONS_010`.
- bea0846: Retention periods, the pairing token's lifetime and per-user cap, and the
  default and auth-failure rate limits are read from config, each overridable by
  an env var documented in `.env.example`. Defaults are unchanged.
- 51c52fd: Credential kinds are now contributed to the auth kernel with `AuthModule.contributeCredentials`, so `auth` no longer imports the modules built on it.
- f099524: Adopt the authorization kernel. A route that declares no policy no longer admits any authenticated caller, and two tenants can both define a `manager` role.
- 604707a: Automations: the API gains the `automations` and `inbound-events` modules, shared gains the trigger catalog and schemas, and the client is regenerated.
- 7ff8b30: `@oppenheimer/backend-llm`: one `complete()` client over several LLM providers;
  the API binds it from `LLM_*`.

  Sessions are named from their first prompt: a model with a short deadline,
  otherwise the prompt's own words. `SESSION_NAMER_PROVIDER`,
  `SESSION_NAMER_BASE_URL`, `SESSION_NAMER_API_KEY` and `ANTHROPIC_API_KEY` are gone.

- 4337279: Backlog gauges: `queue_jobs{queue,state}` for every BullMQ queue,
  `outbox_messages{status}` (pending, failed) and
  `outbox_oldest_pending_age_seconds`, sampled every `METRICS_SAMPLE_INTERVAL_MS`
  (15 s) while `METRICS_TOKEN` is set, with `backlog_sample_success` and
  `backlog_sample_timestamp_seconds` per source so a failed or stale sample shows.
  The three outbox gauges come from one `OutboxService.backlog()` statement, so
  they always describe the same moment; the new partial index
  `IDX_outbox_message_failed` (migration `AddOutboxFailedIndex`) keeps its failed
  count off a table scan. The next sample is scheduled only once the last one
  settles, so a slow dependency spaces samples out instead of stacking them, and
  every queue is resolved at boot, so a missing one fails the boot by name.
- 64d3f7a: Remove the Stripe `billing` module and the `leads` example the project
  inherited from the Flama starter. Neither was ever composed into the API, so no
  endpoint a deployment served goes away; what goes is everything that existed
  only for them. Stripe billing can be brought back from the Flama starter's
  `billing` plugin, then `pnpm generate:api-client`.

  These are breaking changes for anything that imported the removed names, which
  is why the packages below take a minor bump while they are on 0.x.

  - `@oppenheimer/api` drops `src/billing`, `src/leads`, the `stripe` config and
    the `stripe` dependency, and the `stripe_billing` capability (and with it the
    property on `GET /health/capabilities`). The `lead`, `subscription` and
    `billing_customer` tables, which nothing ever wrote, are gone from the
    schema. The `STRIPE_*`
    variables leave `.env.example`.
  - `@oppenheimer/shared` drops the `billing` and `leads` scope resources and
    permission groups (so the `billing:*` and `leads:*` scopes), the
    `stripe_billing` deployment and client capability, the `Billing` subject, the
    `GET /billing/subscriptions` endpoint policy and the billing and lead schemas.
  - `@oppenheimer/api-client` drops the legacy `BillingApi` and `LeadsApi`
    services and their models, and the regenerated types no longer carry the
    removed scopes or `stripe_billing`.
  - `@oppenheimer/translations` drops the `BILLING_*` and `LEAD_*` error copy and
    the unused billing entry of the team page's permission areas.
  - `@oppenheimer/backend-core`: the capabilities registry's docs no longer use
    Stripe as their example.

- f099524: An optional feature is enabled by its config being present rather than by a `'not-set'` sentinel, and `GET /health/capabilities` serves the client-facing set.
- f099524: New `AuthErrors`, `OrganizationErrors` and `AdminErrors` catalogs; `betterAuthInvoker` folds Better Auth's upstream codes onto them, and the guards throw catalog errors — a missing principal is now 401 rather than 403.
- a880b19: Connecting a host is hardened. An unpaired host is refused a link and stops dialling. The pairing-token cap holds under concurrent mints, and `POST /v1/hosts/pairing` takes `replaces` to retire the token on screen in the same write. The owner is emailed when a machine pairs. The agent prompt is a short template around the install command. `runner uninstall --force` keeps the pairing when a session cannot be ended, and a re-run of the installer restarts the systemd unit on the new release.
- 09cea4c: Effort is each CLI's own levels, per model, instead of five product stops.

  - `@oppenheimer/shared`: each model lists its effort levels and default, each agent spells a level once, and `effortLevelFor` decides what may be recorded.
  - `@oppenheimer/runner`: launch effort is keyed by model and dropped when the model lacks it or the saved launch predates levels.
  - `@oppenheimer/api` / `@oppenheimer/api-client`: sessions, their log and automation revisions record only a level their model offers.
  - `@oppenheimer/web` / `@oppenheimer/translations`: the slider draws the model's levels and sends nothing until moved.
  - `@oppenheimer/design-system-web`: `EffortSlider` and `EffortPicker` take their stops from the caller; `EFFORT_STOPS` is gone.

- 79e30e5: Add the `github/` module: connect and disconnect a GitHub App installation, list what it covers live from GitHub, and mint a one-hour token narrowed to one repository. One table, `github_installation`, and no repository table — the installation is the allowlist and GitHub enforces it. `POST /installations` proves the caller can see the installation it claims by exchanging the OAuth code from the same redirect. The six `GITHUB_APP_*` settings are optional and surface as the `github_app` capability.
- bedf387: Foreign keys and indexes for Better Auth's `session` (`impersonatedBy`, `activeOrganizationId`, `activeTeamId`), a unique provider-account key on `account`, indexes on `verification` and the missing foreign-key indexes on `invitation`, and readable names for the auth tables' constraints.
- cdc6219: The probes say less and decide more strictly.

  - `GET /api/v1/health` checks nothing but that the process answers, and always
    serves `{ "status": "ok" }`. The 200 MB heap check is gone: it restarted a
    busy process at its peak.
  - `GET /api/v1/ready` checks PostgreSQL (`SELECT 1` on the app's own pool) and
    Redis (`PING`) concurrently, each within its own deadline
    (`HEALTH_DATABASE_TIMEOUT_MS`, `HEALTH_REDIS_TIMEOUT_MS`), counts
    only an explicit "up" as up, and answers
    `{ status, checks: { database, redis } }` with one word for a failure; the
    reason is logged. The heap and disk thresholds are no longer part of it.
  - **Response shape:** both bodies replace Terminus' `info`/`error`/`details`.
    Nothing in the repository read them.
  - `@nestjs/terminus` is no longer a dependency: nothing uses it.

- c078d0d: `GET /health/capabilities` reports `hosts`, and the console's pairing surfaces mint no token when it is false.
- 8e2de68: Add `hosts/`: pairing tokens, host registration, and the host's boot assertion
  as the `host` credential kind this module contributes to the auth kernel with
  `AuthModule.contributeCredentials`.
- fc0e75d: The hosts backend for the Settings page (`product/design/runner/hosts-settings.md`).

  - `@oppenheimer/api`: a host read carries a derived `status` (`running`, `idle`,
    `offline`, `unpaired`) and `runningSessionCount`, counted by `sessions/`
    through `HostsModule.contributeUsage`. `GET /v1/hosts` leaves unpaired hosts
    out unless `include=unpaired`. Removing a host, from either end, stops the
    sessions running on it. New `GET /v1/hosts/pairing/{id}` returns the token and
    the host it paired, for Add host's "Listening for this host…".
  - `@oppenheimer/shared`: `HOST_STATUSES`, `listHostsQuerySchema`, and an
    optional `cpus` on the host facts, on both Zod entry points.
  - `@oppenheimer/api-client`: regenerated; `getPairingToken`,
    `PairingTokenStatusResponseDto`, `HostStatus`.
  - `@oppenheimer/runner`: the facts report the logical CPU count as `cpus`.
  - `@oppenheimer/api`: host metadata tables (`host_inventory`, `host_presence`,
    `host_network`, `host_event`), backfilled from `host`; the old columns stay
    until the code switches over (`product/design/runner/host-metadata.md`).
  - `@oppenheimer/api`: heartbeats write `host_presence` and, only when the
    machine changed, `host_inventory`, with the change on the host's timeline;
    host responses carry `machine`, `vitals` and `network`;
    `GET /v1/hosts/{id}/timeline`. The network a runner connects from is
    recorded and placed with DB-IP Lite (`HOSTS_GEOIP_CITY_DB`,
    `HOSTS_GEOIP_ASN_DB`, the `ip_geolocation` capability); a move to another
    country or network operator emails the owner. A daily job purges networks
    unseen for 90 days and timeline entries past 180.
  - `@oppenheimer/runner`: reports OS name, kernel, CPU model, memory, disk
    total, virtualization, cloud, time zone, boot time and service manager,
    and available memory on the heartbeat.
  - `@oppenheimer/backend-email`: `sendHostNetworkChanged` and its template.
  - `@oppenheimer/translations`: `emails.hostNetworkChanged`.

- 2202daa: A session's first task can carry images.

  - `@oppenheimer/shared`: `session.create` carries `images` for runners that name `session.create.images`; `POST /sessions` takes `attachmentIds`.
  - `@oppenheimer/api`: `POST /v1/sessions/attachments` stages an image for the create that names it.
  - `@oppenheimer/runner`: pulls a create's images and names their paths to the agent with the task.
  - `@oppenheimer/frontend-consumer`: `useUploadSessionAttachment`.
  - `@oppenheimer/web`, `@oppenheimer/translations`: the paperclip and paste attach images to the first task.

- 5bd4a8b: New session sets how a session is launched, and `POST /sessions` takes it.

  The route grows a `launch` object — model, permission level, effort — and the
  `prompt` typed into the composer. The launch is folded onto `work_session` so a
  restart can relaunch a session the way it was launched without walking its log.
  The prompt is a log entry and rides `session.create` to the host, where it
  becomes the agent's trailing argument rather than something typed at a running
  terminal — so nothing about the composer waits on the relay, and exactly one of
  the two ends ever writes `prompt.first`. It also names the session, through a
  new `openai-compatible` namer provider that covers Groq, Together, vLLM and a
  local Ollama.

  The agent catalog in `@oppenheimer/shared` grows each agent's models and the
  argv its permission levels, effort stops and first task map to, read off
  claude 2.1.278's and codex-cli 0.155.1's own `--help`.

  **Breaking, `@oppenheimer/frontend-consumer`:** `SessionEntity` was modelling one
  repository, one branch and a `running | idle | stopped` state the control plane
  had stopped sending. It carries `checkouts`, the derived `state` group and the
  stored `lifecycle` now, and `create` takes an idempotency key from its caller.

- f099524: Domain events and queued jobs are staged in the same transaction as the write that owes them, so a crash between commit and dispatch no longer drops them.
- f099524: Sign-up grants the default role and provisions the personal workspace through domain use cases rather than SQL in a Better Auth hook. A slug with no URL-safe characters falls back to `workspace-…` everywhere, and `ROLE_007` replaces a bare 500 when a system role is missing.
- 2dc27d2: Plan: a task board, goals and a calendar, the console rail's third item
  (`product/design/plan/plan.md`).

  - `@oppenheimer/api`: the `tasks` module (tasks, goals, the board's order,
    starting or linking a session, the attach rule) and the `calendar` module
    (personal events, read-only Google Calendar through a port, the sealed
    refresh token under `CALENDAR_TOKEN_KEY`), with the `google_calendar`
    capability, two migrations and the `Task` and `Calendar` rules on `owner`.
  - `@oppenheimer/web`: `/plan` (the board and its dialogs), `/plan/calendar`
    (the month and its layers) and `/plan/calendar/google` (Google's return),
    the Plan rail item, and "Back to task" in a session's status bar.
  - `@oppenheimer/frontend-consumer`: the `tasks` and `calendar` modules and
    their query hooks; `toCreateSessionRequest` is shared by both start paths.
  - `@oppenheimer/frontend-web`: `DateField`, `TimeField` and calendar-day
    helpers in the `i18n` concern.
  - `@oppenheimer/api-client`: regenerated for the new routes.
  - `@oppenheimer/shared`: the task, goal and calendar schemas, the `tasks` and
    `calendar` scopes and the `Task` and `Calendar` subjects.
  - `@oppenheimer/translations`: the `tasks` and `calendar` namespaces,
    `nav.plan`, the date and time field copy and the new toasts.

- e505b9e: A host gets the repository ready while New session is still being written:
  picking a host and a repository sends `repository.prepare`
  (`POST /v1/sessions/prepare`), and the host clones or fetches it and builds a
  spare worktree, so the create that follows starts in about a second. A first
  clone is shallow and deepened in the background, checkouts write from one
  worker per core, and session branches are cut `--no-track`.
- 0918701: A username on the account, `POST /profile/email` and `DELETE /profile`; a password change keeps the device signed in.
- 8d78094: Add the `projects/` module: `GET /v1/projects`, `GET /v1/projects/{id}` and `PATCH /v1/projects/{id}` (name only — a project's slug is its directory name on every host that holds it).
- 173bb4c: Projects are a saved scope a person creates, and metadata only. `POST /projects` takes a name, the repositories (replaced as a set on `PATCH`, each with a base branch and a default flag) and a default host and agent; the slug comes from the name and never changes. Nothing is derived from a repository any more: `originGithubRepoId` is gone, and a session that names no project is listed in the workspace's **Unassigned** project, which every workspace has and which cannot be renamed or archived (`PROJECTS_008`). `POST /sessions/{id}/move` lists a session under any active project without anything moving on the host: the layout has no project level and a session's branch is `oppenheimer/<session>`. `session.create` no longer carries `projectSlug`. `GET /sessions` gains `githubRepoId`, `agent` and `sort`. The console's New project is a page (`/projects/new`) that returns to New session on the project it made; the project chip starts on Unassigned, and each sidebar row gains a Move to project menu. The translations gain a `projects` namespace. `PROJECTS_004` and `SESSIONS_009` are no longer raised.
- fe25a5e: Prometheus metrics.

  - `@oppenheimer/backend-core` gains `MetricsModule.forRoot` (the application's
    own registry, with process metrics), `createMetricsProvider` /
    `InjectMetric` for a module's own counters, gauges and histograms, and
    `HttpMetricsModule.register`: `http_requests_total{route,status_class}` and
    `http_request_duration_seconds{route}`, labelled by route group through a
    policy the application owns (at most 100 rules and 20 groups), every series
    created at zero, aborted connections counted apart and never timed. Built on
    `@prometheus-io/client`, the maintained successor of `prom-client`.
  - The API serves the registry at `GET /api/v1/metrics` when `METRICS_TOKEN` is
    set, to HTTP Basic auth with the token as password, and answers 404
    otherwise. The endpoint is not in the OpenAPI document.

- cefbc53: Pull requests: a queue of the watched repositories' open pull requests read live from GitHub (Mine, Review requests, Watching), each in a rule-based lane with what holds it; a briefing with the path to merge, the description, the diff with line comments, and a review that approves and merges in the user's own name; watched repositories; and analytics of the review period against the one before.
- f099524: `TOKEN_002` and `TOKEN_005` report the offending scopes in `detail` and as `ungrantableScopes` / `missingScopes`, instead of interpolating them into the catalog message.
- f099524: Entry points load the root `.env` through `@oppenheimer/env/load`; the TypeORM CLI previously loaded no env file at all.
- bbacd49: Build the runner ↔ control-plane link so a session can be created and run from the console.

  - API: `relay/` mounts the two sockets of the protocol on the API's own HTTP server — the runner link (`GET /api/v1/relay/runner`, boot assertion as bearer, hello/welcome, heartbeat → host presence, `events.append` → the session log, acked by key) and the browser attach socket (`GET /api/v1/relay/attach`, single-use ticket as the subprotocol, re-checked against the session and the workspace membership). `links/` holds the per-host link registry and the real `SessionDispatchPort`, replacing the pending adapter.
  - Runner: `internal/link` dials out with a per-dial EdDSA boot token, pins the control plane's key fingerprint from `welcome`, reconnects through the ladder with an epoch, streams PTY reads as attachment-id-prefixed frames and reports events with `<runId>:<n>` keys, resending what was not acked. `session.create` maps the structured launch onto the agent's argv through the catalog mirror; the sessions service gained `Stop` and a caller-provided id.
  - Web: `SessionStream` is the real transport over the attach socket, minting a fresh ticket per (re)connect; the terminal shows `offline` while the host holds no link.
  - Credentials: `credentials.token` is answered with a `credentials.grant` sealed to the host's key (Ed25519 → X25519, ephemeral ECDH, HKDF, AES-256-GCM); the runner's git credential helper pulls the token over the link, unseals it and holds it in memory until expiry or `credentials.revoke`. Hello reconciliation re-dispatches a launch the host never carried out and records stopped a session it lost. `attachment.credit` pauses PTY reads at 256 KB in flight; `host.preflight` and `host.update` are handled.
  - Shared: the protocol gains `welcome`, `session.stop`, `session.detach`, `command.failed`, `attachment.closed` and the attach socket's own vocabulary; `CacheService` gains `take()` (`GETDEL`).

- f099524: Conditional User permissions are enforced against the loaded record, and listing the global user directory requires `manage User`. A non-admin caller with only `read User` now receives 403; organization-scoped member endpoints cover tenant directories.
- 8fab63d: Add server-evaluated feature flags, wired into the API and the console.

  Flags are declared in code, targeted in the database, evaluated on the server
  and read on every client from one endpoint — the shape Stripe and Revolut
  describe for their own. Ported from the Flama starter.

  - **`@oppenheimer/shared`** gains `feature-flags/`: the `FEATURE_FLAGS` catalog
    (every flag the code may read, with its kind, owner, safe default and — for
    temporary flags — expiry), the pure evaluator (ordered rules, segments,
    semver targeting on the app build, deterministic MurmurHash3 percentage
    splits bucketed by organization), and the Zod schemas for targeting writes.
    Like `agents` and `protocol` it is reached through its own subpaths, not the
    root barrel: `@oppenheimer/shared/feature-flags`, and the Zod-free
    `@oppenheimer/shared/feature-flags/catalog` for the web bundle. A `flags`
    scope group, a `FeatureFlag` subject and a `GET /feature-flags/admin`
    endpoint policy join the catalogs.
  - **`@oppenheimer/api`** gains a `feature-flags` module. Every replica holds
    all targeting in memory and evaluates without I/O, polling a cheap
    fingerprint to stay in sync and keeping its last good snapshot through a
    database blip. `GET /v1/feature-flags` serves the caller's evaluated client
    flags (signed out too); the endpoints under `/v1/feature-flags/admin`,
    `/segments` and `/changes` edit targeting, pull kill switches, manage
    segments, explain an evaluation and read the audit trail, which every change
    lands on through the outbox. `@RequireFlag('key')` gates a route on a flag,
    and token creation is now behind the `api_token_creation` kill switch. New
    error codes `FLAG_001`–`FLAG_007`. Migration `AddFeatureFlags`, every point
    in time `timestamptz`.
  - **`@oppenheimer/api-client`**: the regenerated client carries the feature
    flag operations and DTOs.
  - **`@oppenheimer/frontend-core`**: a `feature-flags` kernel module and
    `useFeatureFlag` / `useFeatureFlagValue` / `useFeatureFlags`, typed by the
    catalog, reading the API rather than PostHog. Flags are prefetched as soon as
    the session is known, persisted with the query cache, and an `experiment`
    flag records a `feature_flag_exposed` event. `OppenheimerApp.create` takes
    `featureFlags: { platform, appVersion }`.

    **Breaking:** feature flags leave the analytics port. `IAnalyticsClient` no
    longer has `getFeatureFlags` / `onFeatureFlags`, `AnalyticsService` no longer
    serves flags, `analyticsKeys.flags` is gone, and `isFlagEnabled` moved to the
    `feature-flags` module. `useFeatureFlag(key)` keeps its name but now takes a
    catalog key and reads the server's answer.

  - **`@oppenheimer/frontend-web`**: the PostHog adapter drops its flag methods
    and switches PostHog's own flag loading off.
  - **`@oppenheimer/translations`**: messages for `FLAG_001`–`FLAG_007`, and the
    control-plane copy for a flags screen (`control.flags`, `nav.featureFlags`).
  - **`@oppenheimer/web`** reports its platform and build when it asks for its
    flags.

  `pnpm check:flags` (in CI) fails on a temporary flag past its expiry date and
  on a flag the catalog declares but no code reads.

- b2fd6a1: A session takes files, not only images: PNG, JPEG, GIF and WebP as before,
  plus PDF and UTF-8 text (plain, Markdown, CSV, JSON, code, logs), pasted,
  dropped or attached to the first task. Every file is judged by its bytes at
  the API and again on the host: executables, archives, scripts with a `#!`
  line, SVG and HTML are refused whatever they are called, and the runner
  names each file itself. A runner announces the wider set with the
  `session.files` capability; an older one is still sent images only.
- 3404cd3: A session's terminal can be shared with a link, to watch or to type, for anyone, any signed-in account or named people (`product/design/sessions/session-share-links.md`).
- ca05d90: Cheaper runner-link traffic and a keyset session list.

  - `@oppenheimer/api`: a batch of session events lands in one `INSERT` (the
    `MAX(seq)` read still runs after the row lock, in its own statement), and the
    runner's append no longer reads the session before its transaction
    (`appendEventsForHost`). A link's queued `events.append` batches for one
    session are coalesced into one append and acknowledged per `batchId`. The
    queue is bounded: the socket is paused at 64 waiting batches, resumed at 16,
    and closed with 1013 at 256 or after a 10 s pause; the keepalive does not
    terminate a link it paused. Runner frames are capped at 512 KiB by `ws`
    itself (1009). A heartbeat is one statement when the inventory is unchanged:
    `recordVitalsIfPaired` replaces `recordVitals` and the host-row read.
    `GET /v1/sessions` takes an opaque `cursor` and answers `meta.nextCursor`;
    page mode is unchanged apart from `recent`'s id tie-break now running
    descending.
  - `@oppenheimer/shared`: `listSessionsQuerySchema` takes an optional `cursor`.
  - `@oppenheimer/api-client`: regenerated — `cursor` on `listSessions`,
    `nextCursor` on `SessionPageMetaDto`, whose counts are now optional.
  - `@oppenheimer/frontend-consumer`: `SessionsRepository.findAll` walks the list
    by cursor instead of by page and count.

- f101364: Sessions, their checkouts and the append-only log the session row is a fold of,
  behind eleven routes over three tables.

  `DELETE /projects/{id}` archives a project and lands here too: it asks the module
  that owns sessions whether any work is still open, through a port that module
  registers, and refuses when nothing answers. Naming a session from its first prompt
  is optional configuration — with no provider set, a session keeps its slug.

- 1ad71b4: Module layout is now a machine-checked contract: `services/` is gone, a probe is not a use case, and `pnpm check:api-structure` enforces the shape.
- f099524: Describe scope and permission-catalog responses properly in OpenAPI, so the generated client keeps their types. The wire format is unchanged.
- 818f20c: `GITHUB_015` and `CALENDAR_010` are 429s with `Retry-After`, declared on every route that reaches GitHub or Google. `@oppenheimer/backend-core` gains `UpstreamLimiter` and `AppError.retryAfterSeconds`; `@oppenheimer/backend-cache` gains `CacheService.setMax`.

### Patch Changes

- 9e28367: The relay no longer crashes on a malformed frame or a reset connection: the browser attach socket listens for errors from the moment it is upgraded, a ticket lookup that fails closes the socket with 1011 instead of leaking an unhandled rejection, and every upgrade socket has an error listener while a gateway awaits.
- 369c7f8: Authorization stops re-reading roles on every request.

  - `@oppenheimer/api`: a user's role-derived permissions are cached in Redis,
    keyed on three version counters read in one query per request — the
    organization's `roleVersion`, the new `role_catalog_version` (global roles)
    and `user_role_version` (a user's global assignments), added by migration
    `AddAuthzVersions`. Every role and assignment write bumps the counter that
    covers it in its own transaction, so a revocation is visible on the next
    request on every replica. Platform roles resolve from an in-process snapshot
    of the global roles; the access-scope interceptor reuses the role ids the
    ability was built from and reads team membership in one join. A warm
    guarded, scoped request makes 3 authorization queries instead of 6. Redis
    failing falls back to the database.
  - `@oppenheimer/backend-core`: `requestMemo(request, key, compute)`, one
    in-flight computation per key per request, evicted on rejection.
  - `@oppenheimer/backend-authz`: `ResolveScopeInput.roleIds`, optional, for a
    caller that already knows the roles.

- 80d97c0: Automations: the hourly rate caps hold under concurrency, and the runs list reads only its window.

  - The one-minute schedule tick runs every statement on its own transaction's
    connection. It reads the workspaces' limits and the last hour's counts once,
    inside the claim, and counts the runs it queues as it goes, so a batch cannot
    fire past a cap. It claims triggers `FOR NO KEY UPDATE SKIP LOCKED`.
  - Event firing and the tick take a per-workspace advisory lock around count and
    insert (`fireUnderCaps`), so concurrent events, or events and a tick, cannot
    all take the last slot. An event reads the workspace's settings once.
  - The runs list scopes on `automation_run."organizationId"` beside the window,
    so the scan starts at the window, and it reads its counts in one grouped
    statement instead of two. The response is unchanged.
  - The run-limit sweep skips runs live past the platform ceiling plus an hour,
    so they can no longer take every slot, and it reads each automation and owner
    once per tick.
  - Archiving a project finds its automations by workspace and project.

- 1c9d474: Banned and deactivated accounts are refused on every credential.

  - One rule, `isAccessAllowed` (`auth/domain/account-access.policy.ts`): an
    account may act unless it is deactivated or under a ban that has not expired.
  - API tokens and OAuth (MCP) access tokens of a banned owner now get
    `TOKEN_003`; before, only `isActive` was checked.
  - A browser session (cookie, or session token as bearer) of a deactivated or
    banned account now gets `AUTH_001`, with the same detail as no session;
    `OptionalApiAuthGuard` routes treat the caller as anonymous.
  - Deactivating an account through `UpdateUserCommand` raises
    `UserDeactivatedDomainEvent`; its handler deletes the account's Better Auth
    sessions and rotates its delegated-session generation.
  - `AdminService.ban` and `.unban` rotate the delegated-session generation, so
    façade calls through a credential work again straight after an unban.

- 4420967: Bound both Postgres pools. TypeORM's and Better Auth's pools are sized by
  `DB_POOL_MAX` (10) and `DB_AUTH_POOL_MAX` (5), fail a query that waits longer
  than `DB_CONNECTION_TIMEOUT_MS` (5 s) for a free connection, and send
  `statement_timeout` (`DB_STATEMENT_TIMEOUT_MS`, 15 s), `lock_timeout`
  (`DB_LOCK_TIMEOUT_MS`, 5 s) and `idle_in_transaction_session_timeout`
  (`DB_IDLE_IN_TRANSACTION_TIMEOUT_MS`, 30 s) to Postgres, with
  `application_name` `api` and `api-auth`. Boot migrations run first on a
  single connection of their own (`api-migrations`) without those timeouts.
- 5a49133: - A membership whose application role cannot be written is undone rather than
  left on the roster: adding a member, changing a member's role and accepting
  an invitation now roll the Better Auth write back, as creating an
  organization already did. Accepting an invitation whose system role is
  missing answers `ROLE_007` instead of a bare 500.
  - Removing a member or leaving takes their roles, access grants and session
    selection in one transaction.
  - `GET /v1/organizations/{orgId}/members` filters in the database, and is no
    longer capped by Better Auth's page size.
  - `POST /v1/organizations/check-slug` answers `available: false` only for a
    taken slug; any other refusal is the problem document it is.
  - `POST /v1/admin/users/{id}/sessions/revoke` finds the session by id, and the
    admin session list reads every row rather than the first 1,000.
  - An organization created from the console raises `OrganizationCreatedDomainEvent`
    rather than sign-up's `PersonalWorkspaceProvisionedDomainEvent`.
  - Operation ids of admin, organization, invitation and workspace routes the
    console does not call now name their use case (`add` → `addMember`,
    `ban` → `banUser`, …).
- 91b98ed: Two fixes in the API. The active API token limit is now enforced atomically, so
  concurrent requests can no longer create tokens past it. An allowlist entry
  written as an IPv4-mapped IPv6 prefix, such as `::ffff:203.0.113.0/120`, now
  matches the IPv4 clients it names. Feature flag writes can no longer race one
  another or a segment delete, and a failed audit write or flag reload for a flag
  change is retried instead of being dropped.
- 323ae84: Security hardening follow-ups.

  - `POST /v1/sessions/{id}/attach-ticket` and `POST /v1/sessions/{id}/restart`
    answer `404 HOSTS_001` when the caller can no longer use the session's host
    (a revoked grant, an unpaired host). Redeeming a ticket checks it too, and
    an open attachment is judged again every minute (session state, workspace
    membership, account standing, host access) and closed with the matching
    reason and code when refused; a check that throws keeps the socket.
  - A GitHub webhook body replayed under a new `X-GitHub-Delivery` is the
    delivery already stored: `inbound_delivery.payloadDigest` (SHA-256 of the
    raw bytes) is unique per source. Events older than the delivery retention
    window are dropped when a delivery is processed.
  - `installation` suspend/unsuspend webhooks apply in the order of GitHub's own
    timestamp (`github_installation.statusChangedAt`), so a late retry cannot
    undo a newer change; `suspendedAt` holds GitHub's time.
  - `inbound_delivery.eventCount` is the total of the delivery's events, so a
    re-run no longer resets it to 0.
  - The automation prompt's untrusted-data envelope escapes its attributes and
    carries `<`, `>` and `&` in the JSON as `\u` escapes, so the event's text
    can never close it.
  - Bull Board stays off with a password shorter than 16 characters, with a
    warning at boot.
  - A banned or deactivated owner's host is refused at the runner link
    handshake and its open link is closed by a heartbeat within a minute; a session's
    git token is not minted for a creator who may not act.
  - A ban or unban made straight through Better Auth
    (`/api/auth/admin/ban-user`, `/unban-user`) rotates the account's
    delegated-session generation, as `AdminService` already did.

- 141d0ec: Index the automation and session hot paths and drop two unused indexes.

  - New: `IDX_automation_run_dispatched` (partial, the live-run checks on every
    tick and dispatch), `IDX_automation_run_created_brin` (the nightly run purge),
    `IDX_work_session_event_first_prompt` (partial, the first prompt on a runner's
    hello), and `IDX_work_session_created_by` / `IDX_session_checkout_installation`
    behind two foreign keys that had none.
  - `IDX_automation_trigger_automation` is rebuilt with `automationId` first.
  - Dropped: `IDX_session_checkout_session` and `IDX_work_session_organization_state`.

- a0e23bd: Operations are named by one factory and a collision fails generation; nullable enums list `null` (`nullableEnum`).
- bb3c4e8: A runner link's event batches are recorded in the order they arrived.
- 2063d42: A rate-limited request answers `RATE_001` with a `retryAfter` member instead of a codeless 429. `POST /v1/access-grants` returns the grant it created, instead of falling back to another grant in the organization.
- 97791d0: Index the admin user search and the four foreign keys that had no index.

  - The `pg_trgm` extension and `IDX_user_search_trgm`, a GIN over `user` `firstName`,
    `lastName` and `email`, so a search of three or more characters no longer
    scans the table.
  - New `IDX_github_installation_installed_by`, `IDX_host_pairing_token_redeemed_host`
    (partial), `IDX_user_role_organization` (partial) and `IDX_user_role_role`.

- fb396c1: Better Auth sessions are cached in Redis, and each credential is resolved once
  per request.

  - `secondaryStorage` over the shared `REDIS_CLIENT`, keyed `ba:<sha256>` so no
    session token is a key name; sessions are still written to (and revoked
    from) the `session` table, which answers whenever Redis misses or is down.
    A cookie request no longer reads the `session` table; a bearer session token
    costs one OAuth lookup instead of three queries.
  - Every session row Better Auth deletes drops its cached copy first, and a
    revocation that cannot reach Redis fails instead of half-succeeding.
  - New `SESSION_CACHE` port: deactivation, profile and avatar edits, a removed
    member, the provisioned personal workspace and account deletion refresh or
    drop the cached copies in the same request. "Sign out other devices" also
    sweeps sessions Better Auth's cache index never knew.
  - The rate limiter keys a bearer by a digest of the secret and a browser by its
    signed session cookie, with no database or Better Auth call; refused
    credentials count against their IP (30 a minute, then `RATE_001`).
  - Delegated sessions for scoped credentials are minted only on routes marked
    `@UsesBetterAuthSession()`, and read in one Redis round trip.
  - An API token's `lastUsedAt` is written at most once a minute, by a guarded
    update that leaves `updatedAt` alone.

- d1a5af2: Internal cleanup with no change on the wire: the OpenAPI document and every
  problem document stay the same.

  - Session commands and queries load their session through
    `SessionLoaderResolver` (`find`, and `requireLive` for the commands that
    refuse a resolved session); closing a resolved session is still a no-op.
  - Automation handlers use `requireFound` for their not-found check.
  - The users and roles list queries use `@oppenheimer/shared`'s
    `paginationSchema`, and the four list endpoints build `meta` with
    `toPageMeta` and their response DTOs with `PaginatedResponseDto`.

- ff6d0c6: An automation run reserves its slot, so the overlap and capacity guards
  actually cap.

  `liveRunsPerHost` and the overlap policy were weighed against counts read a
  moment before the run launched, and the runs processor dispatches four at once:
  every worker read the same counts, every worker passed. Measured on a real
  stack — ten manual runs of an automation whose overlap is `skip`, which means
  one live run — **four** sessions started, one per worker. The same burst now
  starts one.

  The reservation is a new `automation_run."claimedAt"`, written under a per-host
  advisory lock against counts read inside it, and counted by both guards while
  it is fresh. It is deliberately not another `outcome`: the run stays `pending`
  while it holds a slot, so the state machine every client reads is unchanged and
  "dispatched implies a session" keeps holding — a first version of this fix
  marked the run dispatched early and broke exactly that, which the API's own e2e
  caught. A claim is honoured only while fresh, so a process dying between the
  claim and the session frees the slot with nothing to clean up.

- 9492e18: Point an account's org-less sessions at the personal workspace in the transaction that provisions it. Sign-up's own session was written before the workspace existed, so it carried no active organization and every org-scoped route refused the workspace's owner until they signed in again.
- 3de723c: Open the request's correlation id in middleware, so a guard's refusal carries it.

  - Removed: `RequestContextInterceptor`. Guards run before interceptors, so a
    401, 403 or 429 a guard threw went out with no `correlationId`.
  - Added: `RequestContextMiddleware`, which the API applies to every route in
    `AppModule.configure`, and `resolveCorrelationId` / `isValidCorrelationId` /
    `CORRELATION_HEADER`. An inbound `x-correlation-id` is honoured only when it
    is 1–64 characters of `[A-Za-z0-9._:-]` (the first value of a repeated
    header); anything else becomes a fresh UUID.
  - `buildPinoHttpOptions` sets `genReqId`, so the request log's `req.id` is the
    correlation id (no longer pino's counter), and every response, including the
    Better Auth routes, echoes it as `x-correlation-id`.

- 1094480: Creating a role no longer falls back to a global role for any caller when the
  request has no organization. `POST /v1/roles` without an active organization
  still creates a global role for a platform admin (`manage all`), and answers
  `ROLE_008` (400) for anyone else instead of writing a role every tenant reads.
  The command must set `CreateRoleCommand.global` explicitly, and the handler
  checks `manage all` again before creating the role. Adds the `ROLE_008`
  message in both locales.
- 5a88302: Slim `RepositoryPort`, share the non-tenant TypeORM write path, and move
  "wake after commit" into `OutboxService.transaction`.

  - `@oppenheimer/backend-ddd`: `RepositoryPort` declares only `insert`, `save`,
    `findOneById` and `delete`. `findAll`, `findAllPaginated` and `transaction`
    are gone: nothing called `transaction`, and every implementation dropped the
    `EntityManager`, so writes made inside it never joined the transaction. A
    port that needs a list declares it. New `OutboxService.transaction(work)`
    runs `work` in one transaction and wakes the relay after commit when
    `stageEvents` (with at least one event) or `stageJob` ran on its manager;
    never after a rollback, never when nothing was staged. `writeWithEvents` is
    built on it. New `TypeOrmRepositoryBase<Aggregate, Orm>`: the port's four
    methods for a non-tenant adapter (map, write through `writeWithEvents`, map
    back), with `idColumn` for a table keyed by something other than `id`.
  - `@oppenheimer/api`: the user, feature-flag, flag-segment and user-settings
    adapters extend `TypeOrmRepositoryBase`; roles and API tokens lose their dead
    `findAll` / `findAllPaginated` / `transaction`. Every repository that staged
    outbox rows in its own transaction (projects, inbound events, automations,
    automation runs, hosts, host metadata, sessions, the personal workspace) now
    opens it with `outbox.transaction` and keeps no `staged` flag or `wake()`
    call of its own.

- f099524: Pin the controllers to `ENDPOINT_POLICIES`: a new catalog entry fails to compile until a handler is named for it.
- 7ed4e17: The GitHub App install callback is bound to the person who started it.

  - `@oppenheimer/api`: `POST /v1/installations/install-state` (`startInstallation`)
    mints a single-use, 15-minute state bound to the caller and the workspace and
    answers the App's install URL carrying it. `POST /v1/installations` requires
    that state and spends it before GitHub is called; anything else is
    `GITHUB_011`, one code for missing, expired, reused and someone else's.
  - `@oppenheimer/shared`: `connectInstallationSchema` requires `state`
    (`installStateSchema`).
  - `@oppenheimer/api-client`: regenerated.
  - `@oppenheimer/frontend-consumer`: `useStartInstallation`, and
    `InstallationsService.connect` takes `{ githubInstallationId, code, state }`.
  - `@oppenheimer/web`: Connect GitHub and New session's Manage repository access
    mint the state on click; a callback without one is refused on screen and
    never posted. The first-run walk rides as the state's prefix.
  - `@oppenheimer/translations`: `errors.byCode.GITHUB_011`,
    `onboarding.flow.github.unstarted`, `onboarding.flow.github.starting`,
    `sessions.new.repository.manageFailed`.

- bec9d40: A host boot assertion used in the five and a half minutes before the deploy that
  moved cache keys under `cache:` can no longer be replayed once after it. The
  replay guard also honours the unprefixed marker a replica wrote before the
  prefix (`LegacyReplayMarkerPort`, one `EXISTS`). The check is for one release:
  every such marker has expired by the next one, and it is marked for removal then.
- 88f7898: Generate the runner's link protocol from the shared schema instead of keeping a hand-written Go twin. Wire-neutral: the same bytes on the wire before and after.

  - Shared: `RUNNER_LINK_REFUSAL_HEADER`, `RUNNER_LINK_REFUSALS`, `LINK_FRAME_HEADER_BYTES` and `ATTACHMENT_CREDIT_WINDOW_BYTES` join the close codes in `protocol/link.ts`, and the schema artifact carries every link constant under `x-constants`. The build also writes `protocol-schema/samples.json` (one message of every type, from the build-only `src/protocol/samples.ts`) and, through the new `scripts/emit-link-protocol.cjs`, `apps/runner/internal/link/protocol.gen.go`. Requiring an emitter no longer rewrites its output, so the committed-file specs can fail; `check:generated` runs every emitter's `--check`.
  - Runner: `link/protocol.go` keeps only what is not wire shape; the structs, the type names and the constants are generated. `link/protocol_test.go` decodes every TypeScript sample with `DisallowUnknownFields`, holds each struct and the host's `Facts`/`Tool` to the schema, and checks the constants and gofmt. The lifecycle commands decode into their own messages rather than one merged struct. The package now declares `@oppenheimer/shared`, so a shared-only change runs the Go job.
  - API: the refusal header, the `host-unpaired` refusal and the frame header width come from `@oppenheimer/shared/protocol`.

- e717f42: Harden the runner link. PTY bytes are no longer dropped when a queue fills,
  and the runner's writer sends control frames first, then takes attachments in
  turn, so one pane's output no longer delays another pane's echo. Both sides
  now ping every 15 s, a runner the control plane cannot write to is closed
  rather than skipped, and epochs keep rising across API restarts. The
  terminal's transport (`SessionStream`, the resize coalescer, the replay
  stream) moves from `apps/web` into `@oppenheimer/frontend-consumer`, behind
  `SessionsService.openStream` and `useSessionStream`.
- 2f7fdce: `LlmError` gains the `rate_limited` code and `resetAt`; `@oppenheimer/backend-email` gains `EmailRateLimitedError`. The email worker holds its queue until a provider's reset.
- f099524: Add opt-in SQL query logging (`DB_LOG_QUERIES=true`) that never logs bound parameters.
- a7aa829: `GET /v1/organizations/:orgId/members/me` answers for the organization in the path (`getMembership({ path: { orgId } })`); the unused legacy `OrganizationMembersApi` class is removed.
- a44d660: Every job staged on the outbox carries the correlation id of what owed it,
  passed explicitly: an inbound delivery's processing job takes the receiving
  command's, an automation run's dispatch the firing command's (an event-fired
  run inherits the webhook's id through the event's metadata), and the sweeps
  that re-stage lost jobs record none.
- 249b51b: The outbox relay renews its lease while it delivers a batch. A listener slower
  than the lease (30 s by default) could be claimed and run a second time by
  another replica's poll; now a heartbeat (`OutboxService.extendLease`, every
  third of the lease) keeps the rows, fenced on the relay's owner. The marks that
  end a delivery are fenced too: `markProcessed(ids, owner)` only marks rows that
  owner still leases, and `markFailed` only touches the claim it came from, so a
  relay that lost its lease anyway never finishes or releases another relay's
  claim. `OutboxRelayOptions.heartbeatMs` sets the renewal interval.

  Removed the unused `PaginatedQueryParams` and `OrderBy` types from the package's
  exports; nothing in the workspace read them since list queries moved onto the
  ports that need them.

- 1c2ae71: The outbox no longer puts delivery on the request path, and no longer grows
  for ever.

  - `OutboxService.wake()` returns `void` and does not wait for the drain it
    asks for. Before, `await wake()` resolved only after every drain queued
    ahead of it and a drain of every due row, listeners included, had finished,
    so a webhook accept or a runner `events.append` waited on the global
    backlog. Call it without `await`; an `await` on it still compiles and does
    nothing. Nothing tells a caller when its listeners have run.
  - `OutboxRelay.requestDrain()` runs at most one drain at a time; requests
    that land during it collapse into one more pass, instead of an unbounded
    chain of passes. `drainOnce()` still waits for the drain.
  - The relay marks a batch processed in one statement. A process that dies
    between publishing and that statement redelivers up to `batchSize` rows,
    which at-least-once delivery already allowed.
  - New `OutboxService.deleteProcessedBefore(cutoff, batch)`: the batched
    retention delete of `processed` rows. The API runs it daily
    (`QUEUE_NAMES.OUTBOX_RETENTION`, 7 days); `pending` and `failed` rows are
    kept.
  - `OutboxMessageSchema` declares `IDX_outbox_message_pending` (partial,
    `("createdAt") WHERE status = 'pending'`) and `IDX_outbox_message_created_brin`
    in place of `IDX_outbox_message_status_available`, mirroring the API's
    schema.

- 69b8209: Organization-scoped routes authorize in the organization they name, other routes in the session's organization; a malformed organization id is `AUTHZ_003`, and the unused `X-Active-Organization` header (`AUTHZ_001`) is gone.
- 2d84b28: Pull requests read GitHub under its limits and survive a refused part. Each token keeps at most four requests in flight and waits out `Retry-After` and a spent budget, and a long wait is `GITHUB_015` instead of `GITHUB_009` (#247). Analytics reads at most the 150 most recently closed pull requests and says so when there were more. A pull request whose checks GitHub refuses keeps its row with "Checks unavailable", a repository GitHub will not answer is named instead of failing the queue, and a refused permission says what to grant (#244).
- c412130: The Pull requests area reads the repositories you watch, and nothing until you
  watch one. The queue answers with the rows it could fill and fills more over
  the reads that follow, rather than making you wait for every part of every row;
  a pull request it has not read yet is left out instead of shown with a lane and
  a checks state nobody read. Your own pull requests are recognised from a
  personal installation when you have no stored GitHub grant. The review
  period's numbers are kept in the browser's cache, so Analytics draws them at
  once instead of a skeleton, and a quarter's chart is drawn by the week, as the
  artboard draws it. What a read could not show is one notice rather than a
  callout per repository, part and refusal.
- 9ffae03: BullMQ jobs no longer stay in Redis for ever: every queue removes completed jobs after an hour (at most 1,000) and failed ones after a week, and the durable queues keep their 24-hour window. Emails are retried five times with exponential backoff instead of failing on the first provider error. Each queue is registered once, in the API's `QueueModule`, so every producer gets the same options. The unused `file-processing` queue (`QUEUE_NAMES.FILE_PROCESSING`) and the unused `QueueModule` export of `@oppenheimer/backend-queue` are removed; the package now exports `setupBullBoard` only.
- 942e8dc: One Redis command connection for the API. The cache, the rate limiter and the
  health probe share `REDIS_CLIENT` (`RedisModule`), which fails fast during a
  Redis outage (no offline queue, one retry, 1 s command timeout) instead of
  hanging requests, and is closed on shutdown. Every Redis client, BullMQ's and
  the standalone email queue's included, reads its address from the one `redis`
  config section (`redisConnectionOptions`). The rate limiter runs its script by
  hash (`EVALSHA`) instead of sending it on every request, and the GitHub
  repository picker shares one listing between concurrent requests.

  `@oppenheimer/backend-cache`: `CacheModule.register()` is replaced by
  `CacheModule.registerAsync({ inject, useFactory: () => ({ client, keyPrefix }) })`
  and `RedisCacheService` takes the ioredis client instead of building one; the
  package no longer owns or closes a connection. Every key is written under a
  prefix (`cache:` by default). `reset()` (`FLUSHDB` on the database BullMQ also
  uses) is removed. New: `mget` and `getOrSet`, single-flight per process.

- 9604fe5: The browser attach socket keeps the frames a browser sends while its ticket is
  redeemed. The console sends its viewport the moment the socket opens; when the
  ticket lookups ran longer than that, `ws` dropped the frame with no listener,
  and the relay waited out its two-second viewport timer before attaching at
  80x24. A browser that closes during redemption no longer leaves an attachment
  open on the link.
- 38b511f: Restart brings a session back where it left off, and the stopped pane says so.

  A restart recreated window 0 and started the agent from nothing, replaying the
  first task — so the conversation was lost and the work asked for twice. Now
  that a session names the agent's own conversation, a restart reopens it
  instead: same worktree, same branch, the whole exchange back, and no prompt
  re-sent because the conversation already holds it. Grok joins Claude Code;
  Codex and OpenCode can only resume an id they chose themselves, so they keep
  restarting the way they did.

  The pane that said "This session has stopped. Its work is on its branch" now
  names the branch, says restarting brings the terminal back where it left off,
  and leads with **Restart**. A deleted session has no worktree to return to, so
  it is offered nothing.

- dcc5fe1: Role grants respect CASL conditions, and platform roles resolve from global rows only.

  - `@oppenheimer/backend-authz`: `ungrantablePermissions` and `canGrant` take the
    context the actor's ability was built with and check that each requested
    rule is contained in one of the actor's rules, conditions included. An actor
    who holds `manage Session` only for their own organization can no longer
    write unconditioned `manage Session`, or the rule for another organization,
    onto a role or assign a role that carries it. `describePermission` shows a
    rule's conditions.
  - `@oppenheimer/shared`: new `interpolatePermissionConditions`, which resolves a
    stored rule's `${...}` placeholders the way the ability builder does.
  - `@oppenheimer/api`: role create, update, update-permissions and assignment
    reject such rules with `ROLE_005`, and the detail says whether the caller
    lacks the rule or holds it only under narrower conditions. The role
    catalog's `grantable` list uses the same check. A Better Auth platform role
    (`user.role`) is looked up among global roles only, so a tenant role of the
    same name is never used in its place.

- 5b93fd7: Runner review follow-ups. `systemctl`, `loginctl` and `launchctl` calls now time out after a minute. `runner sessions` refreshes the whole host in one pass. An event batch the link took but never acked is sent again after a minute, together with every batch made after it, in order. The link has one frame cap, `LINK_MAX_FRAME_BYTES` (512 KiB), shared by the control plane and the generated `MaxFrameBytes`: the runner reads nothing larger and never sends anything larger. When the session list in `hello` and `heartbeat` does not fit, it is sent compact, and only past about 2,800 sessions is it truncated.
- 024f31b: User and role search match `%` and `_` literally.

  - Added `likeContains(term)` to `@oppenheimer/backend-core`: an `ILIKE`
    contains-pattern with the term's `%`, `_` and `\` escaped.
  - `GET /v1/users?search=` and `GET /v1/roles?search=` use it, so `a_b` no
    longer matches `axb` and `%` no longer matches every row. `search` is trimmed
    and capped at 100 characters (documented as `maxLength` in the OpenAPI
    document; a longer term is a 400).

- 958dbed: Session cache follow-ups:

  - Signing out every device of a user holding more than a hundred sessions now
    evicts every cached copy. Better Auth hands its `session.delete.before` hook at
    most a hundred rows of a bulk delete, so the rest stayed live in Redis whenever
    its own per-user index had lost them; the hook now evicts all of the user's
    rows when they hold more than it is handed.
  - The admin session list, and revoking one of a user's sessions by id, read the
    `session` table instead of Better Auth's Redis index, so a session signed in
    before the cache existed (or whose index entry was lost) is listed and can be
    revoked.

- 8f5fd3d: A session names the agent's own conversation, so a stopped session can be
  reopened instead of read back.

  These CLIs already keep the transcript — the catalog's `transcriptLocation` is
  where — so nothing said in a session was ever lost. What was missing was a name
  both sides agree on: the CLI picked its own id and told nobody, so the only way
  back to a conversation was the tmux pane, which dies with the session. A run
  stopped by the hour limit left a console screen saying "This session has
  stopped" and nothing else, which for an automation run is the whole result.

  The launch now carries `conversation`, the session's own id, and the catalog
  says per agent how to pin it and how to reopen it — `--session-id` and
  `--resume` for Claude Code. An agent whose CLI cannot be told an id, or that
  keeps no transcript at all (the blank terminal), is sent nothing.

  Verified end to end: a session created, answered, its tmux session destroyed,
  and `--resume` in the same worktree brought back the whole conversation, live
  and ready for a follow-up.

- f099524: Take the Better Auth configuration from `@oppenheimer/auth` instead of a local copy.
- 315ed15: Squash the 51 migrations into one baseline, `InitialSchema`
  (`1790900000000-InitialSchema.ts`, its SQL split by module under
  `initial-schema/`), which produces the identical schema, and
  remove `apps/api/db/ops/` with its hand-run index scripts and rollbacks.
  Nothing had been deployed. A local database created before this change must
  be dropped and recreated: its migrations table names migrations that no longer
  exist.
- 04f899d: A stopped session stops holding its host's automation slot.

  Stopping a session ends its processes and leaves the worktree, so the lifecycle
  deliberately does not move: it stays `open` with `stoppedAt` set, and can be
  restarted. The automation guards counted it as live anyway, so every session
  ever stopped on a host consumed one of that host's slots for good. Measured:
  six stopped sessions filled a `liveRunsPerHost` of two, and every automation on
  that host deferred for ever behind panes that had not existed for hours —
  silently, because deferring is what a busy host is supposed to look like.

  The guards now read `stoppedAt`. Nothing else changes: a live session counts as
  it always did.

- 7844fd3: `StorageService.upload` resolves to the key on every back-end, and
  `getSignedUrl` is renamed `getUrl`.

  - `LocalStorageService.upload` used to resolve to a public URL while
    `S3StorageService.upload` resolved to the key, so a caller's result depended
    on configuration. Both now resolve to the key; `getUrl(key, expiresIn?)` is
    the one way to a URL (signed on S3, `<publicUrl>/uploads/<key>` locally).
  - The avatar adapter persists what `upload` returns instead of working around
    the disagreement.

- b336aae: The polls the workspace event stream covers stand down while it is live: every package poll goes through `usePollWhile(kind, queryKey, active)`, and one coverage table in `workspace-events.ts` says which keys stand down (sessions, their start steps, a pending pairing token) and which only catch up (presence, automation runs); they poll again the moment the stream drops. The API ends every stream on a replica whose Redis subscriber connection closes, so a console is never live and deaf, and the console refetches what the stream covers each time it comes up, the first connect included.
- 4308c64: The two claim-and-restage sweeps recover the rows they were written to recover.

  `AutomationRunRepository.restageStalled` and
  `InboundEventRepository.restageUnprocessed` both read an `UPDATE … RETURNING`
  as if TypeORM answered it with the rows. It answers `UPDATE` and `DELETE` with
  `[rows, affected]`, so each sweep looped over an array and a number, staged two
  jobs a tick whose `runId` / `inboundDeliveryId` was `undefined` — which the
  processor logged as "Unknown … job" and dropped — and never re-dispatched a
  run or restaged a delivery that was genuinely stuck. `restageUnprocessed` also
  reported a constant two abandoned deliveries.

  On a host left running, that was a garbage `outbox_message` row every thirty
  seconds (nearly four thousand of them here) and a matching BullMQ completed
  key, forever. The rule is now in `.agents/rules/typeorm.md`, and both sweeps
  have a regression test whose fake query answers in the driver's shape.

- a81af0d: Every date column is stored as `timestamptz`, so dates reach clients with their offset and no longer read out by the reader's time zone.
- Updated dependencies [24d217d]
- Updated dependencies [27af598]
- Updated dependencies [cb56034]
- Updated dependencies [369c7f8]
- Updated dependencies [a0e23bd]
- Updated dependencies [2063d42]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [604707a]
- Updated dependencies [99219f9]
- Updated dependencies [1ed003e]
- Updated dependencies [eeaf30a]
- Updated dependencies [65a7b1c]
- Updated dependencies [7ff8b30]
- Updated dependencies [64d3f7a]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [a880b19]
- Updated dependencies [7945f7e]
- Updated dependencies [3de723c]
- Updated dependencies [1094480]
- Updated dependencies [affe343]
- Updated dependencies [22e89e4]
- Updated dependencies [fad86a0]
- Updated dependencies [5a88302]
- Updated dependencies [09cea4c]
- Updated dependencies [be76e39]
- Updated dependencies [f099524]
- Updated dependencies [7ed4e17]
- Updated dependencies [79e30e5]
- Updated dependencies [79e30e5]
- Updated dependencies [83f3617]
- Updated dependencies [c078d0d]
- Updated dependencies [8e2de68]
- Updated dependencies [8e2de68]
- Updated dependencies [8e2de68]
- Updated dependencies [fc0e75d]
- Updated dependencies [745dcd8]
- Updated dependencies [88f7898]
- Updated dependencies [2f7fdce]
- Updated dependencies [f099524]
- Updated dependencies [1a51afc]
- Updated dependencies [2202daa]
- Updated dependencies [5bd4a8b]
- Updated dependencies [ed28ce2]
- Updated dependencies [d5d310c]
- Updated dependencies [f099524]
- Updated dependencies [249b51b]
- Updated dependencies [1c2ae71]
- Updated dependencies [c3c7883]
- Updated dependencies [2d00e7e]
- Updated dependencies [2dc27d2]
- Updated dependencies [e505b9e]
- Updated dependencies [0918701]
- Updated dependencies [0918701]
- Updated dependencies [a23b14e]
- Updated dependencies [8d78094]
- Updated dependencies [173bb4c]
- Updated dependencies [fe25a5e]
- Updated dependencies [cefbc53]
- Updated dependencies [2d84b28]
- Updated dependencies [c412130]
- Updated dependencies [d79d831]
- Updated dependencies [9ffae03]
- Updated dependencies [942e8dc]
- Updated dependencies [6b943c3]
- Updated dependencies [38b511f]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [f099524]
- Updated dependencies [1a51afc]
- Updated dependencies [dcc5fe1]
- Updated dependencies [f099524]
- Updated dependencies [bbacd49]
- Updated dependencies [5b93fd7]
- Updated dependencies [8e2de68]
- Updated dependencies [cb56034]
- Updated dependencies [f099524]
- Updated dependencies [024f31b]
- Updated dependencies [8fab63d]
- Updated dependencies [b2fd6a1]
- Updated dependencies [a566fac]
- Updated dependencies [064c443]
- Updated dependencies [3404cd3]
- Updated dependencies [bb3c4e8]
- Updated dependencies [ca05d90]
- Updated dependencies [f101364]
- Updated dependencies [f101364]
- Updated dependencies [8f5fd3d]
- Updated dependencies [f099524]
- Updated dependencies [097956a]
- Updated dependencies [b6676f8]
- Updated dependencies [c237a5f]
- Updated dependencies [7844fd3]
- Updated dependencies [b336aae]
- Updated dependencies [43a17c1]
- Updated dependencies [0e5fd26]
- Updated dependencies [0e25c03]
- Updated dependencies [a81af0d]
- Updated dependencies [ab97201]
- Updated dependencies [818f20c]
- Updated dependencies [e647495]
- Updated dependencies [8d66c87]
- Updated dependencies [1a51afc]
- Updated dependencies [1a51afc]
- Updated dependencies [a0e23bd]
  - @oppenheimer/translations@0.3.0
  - @oppenheimer/shared@0.3.0
  - @oppenheimer/backend-core@0.3.0
  - @oppenheimer/backend-authz@0.2.0
  - @oppenheimer/backend-llm@0.2.0
  - @oppenheimer/backend-ddd@0.3.0
  - @oppenheimer/backend-email@0.3.0
  - @oppenheimer/backend-cache@0.2.0
  - @oppenheimer/backend-i18n@0.1.1
  - @oppenheimer/backend-queue@0.2.0
  - @oppenheimer/env@0.2.0
  - @oppenheimer/auth@0.2.0
  - @oppenheimer/backend-storage@0.2.0

## 0.2.0

### Minor Changes

- 4943eff: Add Better Auth admin (super-admin) and organization (with workspaces) plugins.

  Authentication already ran on Better Auth; this enables its official `admin` and
  `organization` plugins and wires them into the app, plus organization-scoped
  CASL authorization.

  - **`@oppenheimer/api`**: enable the `admin` plugin (super-admin: list/ban/impersonate
    users, set roles, revoke sessions — gated by the new `superadmin`/`admin`
    roles and `BETTER_AUTH_ADMIN_USER_IDS`) and the `organization` plugin
    (organizations, members, invitations, and **workspaces** via teams). New users
    get a personal organization + default workspace on sign-up; sessions carry
    `activeOrganizationId` / `activeTeamId`. Adds ORM entities + a migration for
    `organization`/`member`/`invitation`/`team`/`teamMember`, the admin columns
    (`user.banned`/`banReason`/`banExpires`, `session.impersonatedBy`), and a
    seeded `superadmin` system role. `PoliciesGuard`/`AbilityFactory` now thread
    `session.activeOrganizationId` into CASL so permissions can be org-scoped with
    `${activeOrganizationId}` conditions. System roles that grant `manage all` are
    protected from being stripped of it (admin-lockout guard).

  - **`@oppenheimer/shared`**: new `superadmin` system role and `ORGANIZATION_ROLES`;
    new Zod schemas/types for organization, member, invitation, workspace, and
    admin operations; `activeOrganizationId` / `activeTeamId` added to the CASL
    ability context; new `Organization`/`Workspace`/`Member`/`Invitation`/
    `AuditLog` known subjects. Removes the vestigial `JwtPayload`, `TokenPair`,
    `AuthProvider` types and the unused `AUTH` token-expiry constants.

  - **`@oppenheimer/backend-email`**: new `EmailService.sendInvitation` + invitation
    React Email template, sent asynchronously through the email queue.

  After deploying, run the migration (`pnpm --filter @oppenheimer/api migration:run`).
  The organization/admin operations are exposed to the frontend through the Better
  Auth `organizationClient()` / `adminClient()` plugins (already wired into the web
  and mobile auth clients), not the generated api-client.

- e209380: Add a CLI and an MCP server, both governed by granular per-credential
  permissions.

  Authorization gains a second layer. Roles say what a _person_ may do; **scopes**
  say what a _credential_ may do on their behalf, and the two are intersected on
  every request. A token can never be minted with more reach than its creator
  has, and revoking someone's role immediately narrows every credential they
  issued.

  - **`@oppenheimer/shared`**: the scope catalog — nine permission groups
    (profile, users, admin, roles, organizations, members, invitations,
    workspaces, tokens), each with a Read and an Edit level backed by the CASL
    rules it authorizes. Helpers for parsing, the write ⇒ read implication, the
    OAuth string form, and `grantableScopes`/`ungrantableScopes`, which enforce
    the "never exceed your creator" rule. Plus `ResourceScope` for per-organization
    narrowing, Zod schemas for token creation, and an `ApiToken` subject with
    own-token permissions on the seeded `user` role.

  - **`@oppenheimer/api`**: a new `api-tokens` DDD module (Better Auth 1.6 no longer
    ships an apiKey plugin). Only a SHA-256 digest of each secret is stored;
    tokens support expiry, IP allowlists and organization scoping, and are revoked
    rather than deleted. `ApiAuthGuard` replaces Better Auth's cookie-only guard
    and accepts a session cookie, an API token or an OAuth access token;
    `ScopesGuard` is registered globally and fails closed, so a route that
    declares no `@RequireScopes` cannot be reached by a token at all. The MCP
    plugin adds OAuth 2.1 discovery, dynamic client registration and a consent
    page. New endpoints: `GET|POST /v1/tokens`, `DELETE /v1/tokens/:id`,
    `GET /v1/tokens/permissions` and `GET /v1/me/credential`.

  - **`@oppenheimer/mcp`** (new): an MCP server exposing 26 tools over stdio and
    Streamable HTTP from one registry. Tools declare the scopes they need and the
    tool list is filtered by the credential's effective scopes, so an agent is
    never shown a capability that would be refused.

  - **`@oppenheimer/cli`** (new): `oppenheimer` — login that trades a session for a scoped
    token, token management with a permission catalog, users/roles/orgs/workspaces
    commands, `--json` output, profiles, and `oppenheimer mcp install` to connect an
    agent.

  Deploying runs a migration that adds the `api_token` and OAuth tables and grants
  every user permission over their own tokens. `pnpm generate:api-client` no
  longer needs a running database.

- aa0eefd: Refactor the API toward Domain-Driven Hexagon architecture.

  - Add `@oppenheimer/backend-ddd`, a building-blocks package with `Entity`,
    `AggregateRoot`, `ValueObject`, `DomainEvent`, `CommandBase`, `QueryBase`,
    the `RepositoryPort`/`Paginated` abstractions, a domain/persistence/response
    `Mapper` interface, domain exceptions and `Guard`.
  - Restructure the users module into vertical slices (`commands/`, `queries/`,
    `domain/`, `database/`, `dtos/`, `application/`) on top of `@nestjs/cqrs`,
    with a `UserEntity` aggregate, an `Email` value object, a
    `UserRepositoryPort` and its TypeORM adapter, and domain-event publishing.
  - Invert the `@oppenheimer/backend-ddd` ↔ `@oppenheimer/backend-core` layering: the
    framework-free `RequestContextService` and the `ErrorDefinition` contract now
    live in `@oppenheimer/backend-ddd` (re-exported from `@oppenheimer/backend-core` for
    backwards compatibility), so the domain layer depends on no infrastructure.
  - Document the architecture in `apps/api/ARCHITECTURE.md`, add a
    `/scaffold-module` skill, and enforce the layer boundaries with
    dependency-cruiser (`pnpm arch`, wired into CI and a Stop hook).

- 55e1d1a: Add database-backed, admin-managed roles (dynamic RBAC).

  Roles and their permissions now live in the database instead of a hardcoded
  `defineAbilitiesFor(role)` switch, and admins can manage them through the API.

  - **`@oppenheimer/shared`**: `Actions`/`Subjects` are now free-form strings; new
    `PermissionDefinition` type (with `conditions` for resource scoping, `fields`,
    `inverted`); new `defineAbilitiesFromPermissions(permissions, { user })` that
    builds a CASL ability from a flat permission list and interpolates
    `${user.id}`-style condition placeholders; new role Zod schemas
    (`createRoleSchema`, `updateRoleSchema`, `updateRolePermissionsSchema`,
    `assignUserRolesSchema`, `permissionSchema`); `SYSTEM_ROLE_PERMISSIONS` and
    `SYSTEM_ROLES`. `Role` is now `string` (roles are dynamic).

  - **`@oppenheimer/api`**: new `roles` Domain-Driven Hexagon module with a `RoleEntity`
    aggregate owning `Permission` value objects (stored as `jsonb`) and a
    `user_role` join enabling **multiple roles per user**. Endpoints (admin-only):
    `POST/GET/PATCH/DELETE /roles`, `PUT /roles/:id/permissions` (granular
    permission editing), and `GET/PUT /users/:userId/roles`. The `PoliciesGuard`
    now resolves a user's effective ability from the union of their assigned
    roles' permissions via a new `AbilityFactory` (falling back to the legacy
    `user.role` column). Adds a migration that creates the `role`/`user_role`
    tables, seeds the `admin`/`user` system roles, and backfills existing users;
    new sign-ups are assigned the default `user` role.

  After deploying, run `pnpm generate:api-client` against a running API to
  regenerate the typed client with the new `/roles` endpoints.

- 9c3e158: Add first-class REST modules for organizations, members, invitations, workspaces
  and admin (super-admin) — delegating façades over the Better Auth plugins.

  These expose the Better Auth organization/admin plugin operations as typed,
  Swagger-documented, CASL-guarded NestJS endpoints so they appear in the generated
  `@oppenheimer/api-client` (the plugins' own `/api/auth/*` endpoints are not NestJS
  controllers and never did). The controllers/services delegate to `auth.api.*`
  (via `auth/better-auth.util.ts`) rather than writing the Better-Auth-owned tables,
  so Better Auth remains the single source of truth — no domain duplication.

  - **`@oppenheimer/api`**: new `organizations` module — `OrganizationsController`
    (`/v1/organizations`: create/update/delete/set-active/list/get-full/check-slug),
    `MembersController` (`/v1/organizations/:orgId/members`: list/add/remove/
    update-role/active/leave), invitation controllers (`/v1/organizations/:orgId/
invitations` + self-service `/v1/invitations/:id/accept|reject|cancel`, list),
    and `WorkspacesController` (`/v1/workspaces`: create/update/remove/set-active/
    list/mine/members/add-member/remove-member). New `admin` module —
    `/v1/admin/users` (list/get/create/update/set-role/ban/unban/impersonate/
    stop-impersonating/remove/sessions/revoke/set-password), gated by `manage User`;
    impersonation forwards Better Auth's `Set-Cookie`.

  - **`@oppenheimer/shared`**: added request schemas/types for the above (check-slug,
    add-member, update-member-role, add-workspace-member, and body-only admin
    variants: create/update user, set-role, ban, set-password).

  Run `pnpm generate:api-client` against a running API to regenerate the typed
  client with the new endpoints.

- 719859f: Add a Stripe billing module for subscriptions and revenue.

  - **`@oppenheimer/shared`**: billing Zod schemas and types (`createCheckoutSchema`,
    `createPortalSchema`, subscription + revenue-metrics response schemas,
    `SubscriptionStatus`, `BillingInterval`), and a `Billing` known subject.
  - **`apps/api`**: a new `billing` Domain-Driven Hexagon module with a
    `Subscription` and `BillingCustomer` aggregate, a Stripe `PaymentGatewayPort`
    - adapter, and endpoints:
    * `POST /v1/billing/checkout` — start a Stripe Checkout session
    * `POST /v1/billing/portal` — open the Stripe Customer Portal
    * `POST /v1/billing/webhook` — signature-verified subscription sync
    * `GET /v1/billing/subscription` — the caller's current subscription
    * `GET /v1/billing/subscriptions` — admin, paginated (RBAC `read Billing`)
    * `GET /v1/billing/metrics` — admin revenue metrics (MRR/ARR/churn)

    Subscription state is mirrored locally from webhooks; revenue metrics are
    computed from that table (no live Stripe reads). Adds the `subscription` and
    `billing_customer` tables via migration and enables Better Auth's raw-body
    parser so Stripe webhook signatures can be verified.

### Patch Changes

- a93cf5d: Refresh dependencies and pin the versions that must move together.

  Every package is updated within its semver range, plus a set of majors that
  carry no API change for this codebase: `@sentry/nestjs` 10, `pino-http` 11,
  `@bull-board/*` 8, `nodemailer` 9, `resend` 6, `inversify` 8,
  `dependency-cruiser` 18, `testcontainers` 12 and `@commitlint/*` 21.

  Three pins are added to `pnpm.overrides`, each for a resolution that the
  update would otherwise get wrong:

  - `react-native` — the mobile design system declares it as an unbounded
    `>=0.81.0` peer with no devDependency, so it re-resolved to 0.86 while both
    Expo apps pin 0.81.5. Two copies of React Native meant two incompatible
    copies of its types, and `@oppenheimer/design-system-mobile` stopped building.
  - `@nestjs/swagger` — 11.4.3 added an `exports` map that no longer exposes
    `dist/services/schema-object-factory`, which `nestjs-zod@4` deep-imports.
    Nothing catches this at build or test time; the API simply fails to boot.
    11.4.2 is the ceiling until the `zod` 4 / `nestjs-zod` 5 migration lands.

  Two unrelated robustness fixes in the auth layer, both found while verifying
  the upgrade against a live stack:

  - The standalone BullMQ email queue had no `error` listener. A queue is an
    EventEmitter, so a Redis restart or failover would raise an unhandled
    `error` event and take the API process down.
  - The `welcome` email enqueue in Better Auth's `user.create.after` hook was
    the only unguarded operation in a hook the surrounding code documents as
    best-effort. Better Auth does not await that hook, so a queue failure
    escaped as an unhandled rejection instead of being logged.

- a2998c6: Harden the Stripe billing webhook and gateway error handling.

  - **Out-of-order deliveries**: Stripe does not guarantee webhook ordering, so a
    late `subscription.updated` arriving after `subscription.deleted` could
    resurrect stale state. `SubscriptionEntity` now records the `created`
    timestamp of the last event it applied (`lastEventAt`) and discards anything
    older. Same-second events are still applied — Stripe's `created` has second
    resolution and re-applying identical data is idempotent.
  - **Concurrent duplicate deliveries**: the check-then-insert in the webhook
    handler is not transactional, so two simultaneous deliveries could race
    between the lookup and the insert and surface an unmapped 500. A unique
    violation is now caught and reconciled against the row that won the race.
  - **`sync()` returns whether it applied**, so the handler only persists (and
    only bumps `updatedAt`) when something actually changed.
  - Gateway errors from Stripe are mapped to structured billing errors instead of
    leaking driver-level failures.

  Adds an `AddSubscriptionLastEventAt` migration for the new column.

- Updated dependencies [4943eff]
- Updated dependencies [e209380]
- Updated dependencies [aa0eefd]
- Updated dependencies [a93cf5d]
- Updated dependencies [55e1d1a]
- Updated dependencies [9c3e158]
- Updated dependencies [719859f]
  - @oppenheimer/shared@0.2.0
  - @oppenheimer/backend-email@0.2.0
  - @oppenheimer/backend-ddd@0.2.0
  - @oppenheimer/backend-core@0.2.0
  - @oppenheimer/backend-queue@0.1.1
