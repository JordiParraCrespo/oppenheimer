# @oppenheimer/api-client

## 0.4.0

### Minor Changes

- 1c78fe2: A bot set to run on its host (`runtime: "host"`, through `PATCH /v1/bots/:id`) answers its owner as Claude Code in its own folder on its home host: the runner link carries the turn, its streamed output, its end and Stop; the runner runs it only in `full` exec mode, one turn per bot at a time; each chat resumes its own Claude Code conversation there. A contact's turn stays in the API.
- 5fb9f31: A bot turn that makes 50 tool calls without a word to the person, or a steer from them, stops as `adrift`: a new failure kind beside `stalled` and `loop`, which varied silent tool churn slipped past. It offers no retry, and a goal or a loop goes on past it with the turn's work kept.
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
- d26797d: A bot that works on its home host now says when that host doesn't give bots a full shell, and links to its Home host page instead of offering Retry. A goal pauses because it needs you and a loop stops, rather than running into the same refusal. The failure kind is `host_blocked`. `ChatErrorAction` takes a `render`, for an action that is a link.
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
- 4158d80: Analytics' Sessions tab counts every session in the range, not the 500 most recently active, and pages its table on the API: `GET /v1/analytics/sessions/breakdown` answers one page of sessions, tasks or projects and their total, and `GET /v1/analytics/sessions` no longer sends the lists or `truncated`.
- 9cfd33b: AI's Tools page ranks and pages on the API: `GET /v1/analytics/tools` sends the tools that grew most and the ones that failed most often, ranked over every tool, instead of the whole list, and `GET /v1/analytics/tools/breakdown` answers one page of every tool and their total.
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

- fcb29f7: A bot's sidebar row reads as a session's. Waiting on you (an approval or questions pending, or a failed turn since you last read the chat) is the amber dot; working (a turn queued or running) shimmers the name; a message you have not read, or the row's own Mark as unread, is the blue dot. `GET /v1/bot-activity` lists the bots working and waiting on you; `POST /v1/bots/:id/acknowledge` reads a bot's chat (`bot."acknowledgedAt"`, added by a migration and backfilled to each bot's last message), and each bot carries `unread`. A turn queued or ended raises `BotTurnChangedDomainEvent`, sent on the workspace stream as `botTurn.changed { id, botId }`. `BotItem` takes `working` for the shimmer apart from `live`, its green dot.
- 0044013: A Google event that is a video meeting can be joined from Plan's calendar: its dialog offers Join meeting, opening the event's Meet link, the video link a Zoom or Teams add-on attached, a location that is itself an `https:` address, or a Zoom, Meet, Teams or Webex join link pasted in the location or the description. Calendar events carry it as `meetingUrl`, null when there is none.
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
- 04188eb: An archived project can be restored. `POST /v1/projects/{id}/restore`
  (`restoreProject` in the client) brings the same row back with its slug, so
  nothing is reissued, and announces `project.changed`; restoring an active
  project changes nothing. The automations its archive paused stay paused.
  A bot does it with `restore_project`, which runs like the other project
  writes, and `archive_project` no longer says an archive is final.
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
- f55647d: A console tab acts as one of the accounts signed in on the device, kept in the
  tab and sent on every request (`X-Oppenheimer-Account`, `?account=` on the live
  streams). Switching cancels and clears the cache and lands on Sessions; an
  answer asked as the previous account is dropped. Device-local state (drafts,
  marks, orders, the persisted cache) is kept per account, and a lint rule refuses
  the browser's storage outside the account-scoped store. Log out signs out of
  the tab's account only; a sign-out in another tab moves this tab to another
  account and says which.
- 61a94c0: Several accounts can be signed in on one device. A request names the account
  it acts as with `X-Oppenheimer-Account` (or `?account=` on a stream), chosen
  among the session cookies the browser holds, and is refused (`AUTH_003`,
  `AUTH_004`, `AUTH_005`) rather than served as another account.
  `GET /v1/auth/device-accounts`, `POST /v1/auth/device-accounts/sign-out` and
  `POST /v1/auth/device-accounts/sign-out-all` list the device's accounts and
  sign one or all of them out. GitHub sign-in shows its account chooser.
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

- 113edcb: The pull request queue is stored and paged in SQL. The open pull requests of
  the watched repositories are kept per workspace, current through GitHub's
  webhooks and a reconciling read every 5 minutes and on watch. `GET /v1/pulls`
  answers `{ data, meta }` a page at a time (`scope`, `lane`, `q`, `page`,
  `limit`), with each scope's and lane's count, a literal search, `syncedAt`,
  and `syncing` while a repository has not been read whole, in place of
  `items` and `filling`. The Inbox walks every page and says when the queue is
  still being read.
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

- f93932d: Who answers each WhatsApp chat, at the scale of dozens of groups and hundreds of people. Settings → WhatsApp → a number lists every chat it has seen in Groups and People tabs, with a search, a filter by who answers, a picker per chat (Not answered, the default bot, or a bot) and changes to many ticked chats at once; picking a bot allows the chat. A bot's settings gain Gateways: the WhatsApp chats it answers, Add chats and Remove, and the Telegram bots it answers on. New: `GET /v1/whatsapp/accounts/:id/chats` and `POST /v1/whatsapp/accounts/:id/routes` (session-only). A number allows up to 1,000 chats.
- 3452269: Analytics' Work tab counts every task the range touches, not the first 2,000, and pages its open milestones on the API: `GET /v1/plan/analytics/milestones` answers one page of every open milestone, late first, with their total, and `GET /v1/plan/analytics` no longer sends `truncated`, `milestones` or `milestonesTruncated`, only `openMilestones`. The pager the Analytics tables use moves to the web kit as `ListPager`, with `listPageOf` and `useSearchPage`.

### Patch Changes

- 9b51930: A bot duplicated while its source is deleted is no longer created without the
  source's tool decisions and rules: the copy is refused with `BOTS_001` and
  nothing is written. Creating a bot with a key whose bot was deleted meanwhile
  answers `BOTS_001` instead of a 500. A refused ChatGPT sign-in, Places or weather
  read keeps the failure under it on the error. Eight bot routes gained a
  description in the API reference.
- f2db654: A role's deny whose conditions cannot be evaluated is no longer ignored. The
  permission engine silently skipped conditions it does not support, so a deny
  written with `$or` denied nothing.
  Creating or editing a role now refuses such conditions with `VALIDATION_FAILED`,
  naming where each is. A rule already stored with them fails closed: an allow
  grants nothing, and a deny applies to every record of its subject.

  Two replacements of a person's roles at once no longer leave both sets, or fail
  on a role they share, and a role is created in one transaction with the version
  that invalidates cached permissions.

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
- 56d4948: `DELETE /v1/organizations/{id}` deletes an organization whole or not at all. One
  that still held sessions was refused with 502 `ORG_016` after its members and
  invitations were already gone, so its owner could not open it again. It now answers
  409 `ORG_017`, and the organization, its members, its invitations and the caller's
  selected organization stay as they were.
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
- 7f18bbe: A bot turn that Claude Code ended because its context filled up (autocompact
  thrashing, the window's hard limit, a prompt still too long after compacting)
  no longer reads as "Anthropic refused this request … change the message or
  the model". It fails as the new kind `context`, and the chat says the context
  filled up, that the provider refused nothing, and to have the bot read less
  at once or split the request.
- 74b1f8b: Close access holes found in a security review: adding a member needs a platform administrator, a token mints only within its own scopes and workspaces, a preview ticket no longer opens a terminal, a session cannot hide itself from Active sessions, and production refuses a placeholder or short `BETTER_AUTH_SECRET`.
- 4435b59: The API's descriptions no longer cite the design notes, which were removed from the repository.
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
- 25088d1: The Inbox is permanent: the `inbox` release flag, on by default and due to
  expire on 2026-12-31, is gone. The rail and the phone's tab bar always show
  the item, `/inbox` always opens it, and the `/v1/inbox` routes no longer
  answer `FLAG_003`. Targeting stored for the key is ignored.
- 1496a5f: Deleted sessions no longer come back. A close the host has not answered is folded onto the session (`closeRequest`, and the host's refusal as `closeRefusal`, both on the session response), and the runner's hello is sent every owed close again with the `acceptUnpushedWork` it was asked with, whether or not the host holds the session; a restart request supersedes it. The migration backfills sessions already stuck. The console keeps a row the API still owes a close as "Deleting…", shows one its host refused as "Not deleted" with the host's reason in the delete dialog, and uses the `host_offline` hint to stop watching a close nobody will answer. `SessionItem` gains a `status` word that stays in the age's place.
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

- dee294e: The run-history chart beside the automations runs list draws the period the list picked; `GET /automation-runs/history` takes `from` and `to`.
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

- a0e23bd: The package exports `heyApiSdk`, its types and `applyApiClientConfig` only; the legacy `*Api` classes and the query helpers are gone, and SDK functions take the API's operation names.
- 604707a: Automations: the API gains the `automations` and `inbound-events` modules, shared gains the trigger catalog and schemas, and the client is regenerated.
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

- f099524: Add `HealthApi.deploymentCapabilities()`.
- a880b19: Connecting a host is hardened. An unpaired host is refused a link and stops dialling. The pairing-token cap holds under concurrent mints, and `POST /v1/hosts/pairing` takes `replaces` to retire the token on screen in the same write. The owner is emailed when a machine pairs. The agent prompt is a short template around the install command. `runner uninstall --force` keeps the pairing when a session cannot be ended, and a re-run of the installer restarts the systemd unit on the new release.
- 09cea4c: Effort is each CLI's own levels, per model, instead of five product stops.

  - `@oppenheimer/shared`: each model lists its effort levels and default, each agent spells a level once, and `effortLevelFor` decides what may be recorded.
  - `@oppenheimer/runner`: launch effort is keyed by model and dropped when the model lacks it or the saved launch predates levels.
  - `@oppenheimer/api` / `@oppenheimer/api-client`: sessions, their log and automation revisions record only a level their model offers.
  - `@oppenheimer/web` / `@oppenheimer/translations`: the slider draws the model's levels and sends nothing until moved.
  - `@oppenheimer/design-system-web`: `EffortSlider` and `EffortPicker` take their stops from the caller; `EFFORT_STOPS` is gone.

- c078d0d: `GET /health/capabilities` reports `hosts`, and the console's pairing surfaces mint no token when it is false.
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

- 1a51afc: Generate the client with hey-api.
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

- 173bb4c: Projects are a saved scope a person creates, and metadata only. `POST /projects` takes a name, the repositories (replaced as a set on `PATCH`, each with a base branch and a default flag) and a default host and agent; the slug comes from the name and never changes. Nothing is derived from a repository any more: `originGithubRepoId` is gone, and a session that names no project is listed in the workspace's **Unassigned** project, which every workspace has and which cannot be renamed or archived (`PROJECTS_008`). `POST /sessions/{id}/move` lists a session under any active project without anything moving on the host: the layout has no project level and a session's branch is `oppenheimer/<session>`. `session.create` no longer carries `projectSlug`. `GET /sessions` gains `githubRepoId`, `agent` and `sort`. The console's New project is a page (`/projects/new`) that returns to New session on the project it made; the project chip starts on Unassigned, and each sidebar row gains a Move to project menu. The translations gain a `projects` namespace. `PROJECTS_004` and `SESSIONS_009` are no longer raised.
- cefbc53: Pull requests: a queue of the watched repositories' open pull requests read live from GitHub (Mine, Review requests, Watching), each in a rule-based lane with what holds it; a briefing with the path to merge, the description, the diff with line comments, and a review that approves and merges in the user's own name; watched repositories; and analytics of the review period against the one before.
- f099524: Regenerated: the problem-document schema now reaches the generated client.
- f099524: Regenerated against the tightened user endpoints.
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

- f101364: Regenerated from the OpenAPI document: the eleven session operations, the archive
  operation on projects, and the session, checkout, event and attach-ticket
  response types.
- f099524: Scope arrays carry the `SCOPES` union, the permission catalog carries real DTOs and `GET /v1/users` carries `PaginatedUsersResponseDto` — previously `string[]`, `Record<string, any>[]` and `any`.

### Patch Changes

- 2063d42: A rate-limited request answers `RATE_001` with a `retryAfter` member instead of a codeless 429. `POST /v1/access-grants` returns the grant it created, instead of falling back to another grant in the organization.
- f099524: Regenerated: the documented 401/403 failures now reach the OpenAPI document.
- 669b0d3: Let one generator own every DTO name: `src/common/models/*` now re-exports the hey-api type of the same name instead of holding a second, rotting definition of it.
- 9ed9703: Regenerate against the widened scope enum, so `CreateApiTokenRequest.scopes` accepts the control plane's scopes.
- 1094480: Creating a role no longer falls back to a global role for any caller when the
  request has no organization. `POST /v1/roles` without an active organization
  still creates a global role for a platform admin (`manage all`), and answers
  `ROLE_008` (400) for anyone else instead of writing a role every tenant reads.
  The command must set `CreateRoleCommand.global` explicitly, and the handler
  checks `manage all` again before creating the role. Adds the `ROLE_008`
  message in both locales.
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

- 79e30e5: Regenerate against the installation endpoints: connect, disconnect, list, and the live repository and branch listings.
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

- 8e2de68: Regenerate for the host routes: pairing tokens, registration and the host's own
  uninstall call.
- a7aa829: `GET /v1/organizations/:orgId/members/me` answers for the organization in the path (`getMembership({ path: { orgId } })`); the unused legacy `OrganizationMembersApi` class is removed.
- 2701a0c: Regenerate from the OpenAPI document: `listProjects`, `getProject`, `updateProject` and `ProjectResponseDto`.
- 2d84b28: Pull requests read GitHub under its limits and survive a refused part. Each token keeps at most four requests in flight and waits out `Retry-After` and a spent budget, and a long wait is `GITHUB_015` instead of `GITHUB_009` (#247). Analytics reads at most the 150 most recently closed pull requests and says so when there were more. A pull request whose checks GitHub refuses keeps its row with "Checks unavailable", a repository GitHub will not answer is named instead of failing the queue, and a refused permission says what to grant (#244).
- 024f31b: User and role search match `%` and `_` literally.

  - Added `likeContains(term)` to `@oppenheimer/backend-core`: an `ILIKE`
    contains-pattern with the term's `%`, `_` and `\` escaped.
  - `GET /v1/users?search=` and `GET /v1/roles?search=` use it, so `a_b` no
    longer matches `axb` and `%` no longer matches every row. `search` is trimmed
    and capped at 100 characters (documented as `maxLength` in the OpenAPI
    document; a longer term is a 400).

- b2fd6a1: A session takes files, not only images: PNG, JPEG, GIF and WebP as before,
  plus PDF and UTF-8 text (plain, Markdown, CSV, JSON, code, logs), pasted,
  dropped or attached to the first task. Every file is judged by its bytes at
  the API and again on the host: executables, archives, scripts with a `#!`
  line, SVG and HTML are refused whatever they are called, and the runner
  names each file itself. A runner announces the wider set with the
  `session.files` capability; an older one is still sent images only.
- 064c443: `POST /sessions` takes exactly one checkout. A session with none was accepted,
  then refused by the runner at launch, which makes a session as one worktree of
  one repository; it is now refused with a 400 before a row is written.
  `CreateSessionInput.checkouts` is a one-element tuple to match.
- 1a51afc: Declare `sideEffects`.

## 0.2.0

### Minor Changes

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
