# Analytics in tabs: what each part of the product can measure

Proposed 2026-12-06, at the owner's request. Analytics stops being one page
about the agents' tokens. It becomes the rail item that holds every number
the product keeps, in five tabs:

1. **Work**: how tasks, projects, milestones and the To do list move.
2. **Sessions**: what the sessions did, and how long the agents waited for you.
3. **AI**: tokens, cost, models, tools and the plan's limits, over a few
   pages. This is today's screen (`analytics.md`) and grows from it.
4. **GitHub**: pull requests, reviews and CI. Today's `/pulls/analytics`
   moves here.
5. **Bots**: what the bots did on their own, what they cost, and how often
   they needed you.

The pull requests note foresaw this day (`../pull-requests/pull-requests.md`
§5): "The day analytics covers more than PRs … it becomes its own item in
the rail, with *Pull requests* as one of its tabs, and the Pull requests
sidebar keeps a link to that tab." This note does that, and decides what
each tab shows.

## 1. The question each tab answers

A tab earns its place by one question the person asks often enough to
open it. Each question has a single headline number.

| Tab | The question | Its headline |
|-----|--------------|--------------|
| Work | Am I getting things done, and where does work stall? | Tasks completed, and median cycle time |
| Sessions | Do my agents work, or do they wait for me? | Hours agents waited on you, and your median answer time |
| AI | What does the AI cost me, and is it worth it? | Cost at API prices, and the weekly limit used |
| GitHub | Does my code ship, and what holds it? | Pull requests merged, and median time to merge |
| Bots | What do my bots do without me, and does it work? | Bot turns, and the share that ended well |

The tabs ask different questions, but they all count the same work. The
numbers that join two tabs are the ones nothing else can draw, because only
Oppenheimer holds the task, the session, the tokens and the pull request
together:

- **Cost per completed task**: a task's sessions' cost at API prices
  (AI), over its completion (Work).
- **Task to merged pull request**: from a task's first session to the
  merge of a pull request that session followed (`pull.watched` in its
  log) (Work, Sessions, GitHub).
- **Time agents waited on you**: an agent's blocked time, against your
  attended time (Sessions, AI).

Each joined number appears once, on the tab of its question, and links to
the other tab's view of the same rows.

## 2. What every tab shares

- **One range, in the address.** Today, 7, 30 and 90 days, as now
  (`analytics.md` §6), held in the search params, so switching tabs keeps
  it. A project filter sits beside it on Work, Sessions, AI and GitHub.
  Bots have no project, so the Bots tab shows no project filter, and on AI
  a project filter shows the sessions alone and says the bots are left
  out.
- **Plain tiles first, then the charts, then a table.** This is the shape
  the AI screen settled on (2026-12-06): a row of four to eight tiles,
  each a label over a figure; two or three charts; a table whose rows open
  what they count.
- **Medians with p75, never averages**, for every duration, as the pull
  requests note decided (§5.1): one task open for a month must not move
  the headline.
- **Not measured is not zero.** A figure without data says why ("Not
  reported", "No price", "Measured from 2026-12-04"), as the AI screen
  already does.
- **No ranking of people.** The workspace is personal; when it is not, the
  numbers stay flow, not a leaderboard (`../pull-requests/pull-requests.md`
  §5.1).
- **One read per tab**, computed on read from the tables that exist, with
  no rollups until a query is measured slow. Each tab's read lives in the
  module that owns its rows, and the analytics module composes the ones
  that cross modules, as it does today.
- **The tab is in the path**: `/analytics/work`, `/analytics/sessions`,
  `/analytics/ai` (with its pages below it), `/analytics/github`,
  `/analytics/bots`. `/analytics` opens the last tab the person used, or
  AI the first time, since it is the page they know.

## 3. Work

The tasks, milestones and the To do list. The source is `plan_event`, the
append-only log of every create, completion, reopen, status move, reschedule,
block and session link, with who did it (a person or an agent). It is kept
for good, so this tab can reach any range.

**Tiles:** Completed · Created · Median cycle time · Reopened · Blocked now ·
On time (completed on or before their due date) · Done by agents ·
Cost per completed task.

**Charts:**

- **Throughput**: tasks created and completed per day or week, split by
  who did it (you, an agent). Plan's Stats keeps a summary of the same
  numbers on the project page, and links here for the rest (§9).
- **Where tasks wait**: the median time a task spends in To do, Doing and
  Review, as one stacked bar per week. It reads each task's events in
  order: `status_changed {from, to}` between the open columns,
  `completed {from}` into Done and `reopened {to}` out of it, so the last
  stage before Done (usually Review) is counted. A `created` event has no
  payload, so a task's first column is the `from` of its next event, or its
current status when it never moved. It shows the stage work stalls in, the way the
  pull requests' cycle time shows theirs.
- **Milestones**: each open milestone's done against total over time, with
  the date it reaches 100% at the last four weeks' pace, against its target
  date. Late milestones are drawn first, ten a page (2026-12-19).
- **The To do list**: tasks planned for a day (focused on it, or due), and
  how many of them were done that day. The rest carry over. It shows
  whether the list is honest.

**Table:** by project or by milestone: completed, median cycle time,
reopened, slipped (rescheduled or retargeted), attended time, cost at API
prices and cost per completed task. A row opens Plan filtered to it.

**Needs new data:** one event kind, for the To do list. Planning a task
for a day (`focusDate`) and taking it off the list (`offTodo`) write no
event today, and a `created` event's payload is empty. So once a task's
focus moves, nobody can rebuild which tasks were planned for a past day. A
`focused` kind in `plan_event`, holding the old and new focus day and the
off-list flag, closes that gap. The chart counts from the day it ships and
says so. The rest of the tab needs nothing new. A milestone has no
completed date, so "milestones finished" is computed (all its tasks
done). Rank and text edits are not logged on purpose, so "time editing" is
out.

## 4. Sessions

What the sessions on your hosts and clouds did. The source is
`work_session` and its append-only log, `work_session_event`: every
lifecycle step and every `agent.observed` state (working, blocked, idle,
done). Add `session_turn` and `session_attention` to that.

**Tiles:** Sessions started · Agent working time · Waited on you · Median
answer time · Failed starts · Restarts · Sessions per task ·
Pull requests followed.

**Charts:**

- **Agent time**: the agents' working, waiting on you and idle hours per day,
  from the `agent.observed` intervals. This is "agent time", listed as
  later in `analytics.md` §9.
- **Waiting on you**: the time from an agent becoming blocked to it
  working again (both `agent.observed`), as a median and p75 per day, and
  the hour of day you are slowest. It is the number an agent-first
  workspace exists to shorten. It is read from the agent's states, not
  from your prompts: a prompt typed at the terminal is logged only as
  `session.interacted`, at most one every 5 seconds, so the log cannot
  count your prompts.
- **Starts**: sessions started per day by origin (you, an automation, a
  review, a bot) and by agent, with failed starts marked.
- **Where they run**: sessions by place (worktree, folder, cloud) and by host.

**Table:** by session, task or project: duration, working, waited on you,
restarts, pull requests followed, attended time, cost. A row opens the
session.

**Needs new data:**

- **Host uptime.** `host_presence` holds only the current connection and
  `host_event` logs no connect or disconnect, so "host online 97% of the
  week" needs a `connected`/`disconnected` pair in `host_event`. It is a
  small slice of its own, and the hosts part of this tab waits for it.
- **Prompts and pushes.** Your own prompts are not counted (see above), and
  `session_checkout.pushedAt` is never written: nothing calls
  `markPushed`, and the link has no push report. "Prompts sent" and
  "pushed a branch" wait for the runner to report both. Until then the
  tab counts the pull requests a session followed.
- **Previews** are live reads with no history. They are left out until
  someone asks which session used one.

## 5. AI

Today's Analytics screen, grown into four pages, with the bots counted.
Each page keeps the shared range.

| Page | Shows | Source |
|------|-------|--------|
| **Overview** (`/analytics/ai`) | Today's screen: the eight tiles, the year of activity, the busiest models and hour, time and tokens by day, the table | `GET /v1/analytics`, as built |
| **Models** (`…/models`) | Each model's tokens, cost, messages, sessions and cache hit rate over time; cost per model per day; which agent runs which model | the same rows, by model |
| **Tools** (`…/tools`) | Calls and failures per tool and MCP server over time; tools that grew or appeared; failure rate by tool | `session_tool_usage` |
| **Limits** (`…/limits`) | The weekly and 5-hour windows as curves over the range, each reset marked; how often a window reached 100%; this week's pace and the day it runs out at that pace | `plan_limit_sample` |

**The bots count here too.** The AI tab answers "what does the AI cost
me", and a bot's turns are AI as much as a session's. A bot turn keeps its
model and tokens (`bot_turn`, `bot_model_call`), so `costOf` prices it
like a session's, once its tokens are in the sessions' convention. A bot
turn's `inputTokens` already includes its cache reads and writes, while a
session's input and `costOf` count them apart. So the ledger stores fresh
input (input less cache read and cache write), and the cache hit rate
means the same for both. Clearing a bot's chat deletes the turn rows, so
the cost over a range reads the bots' kept ledger (§7), not the chat's own
rows. Overview's split by source is a change to `GET /v1/analytics`,
which takes the ledger's rows beside the sessions' (slice 6). Limits is
not split: a bot's plan readings live only in `bot_turn.planLimits`,
which a clear deletes, so Limits draws the sessions' readings and says
so. That is the price table the `/usage` card was waiting
for (`../bots/bots.md`, `/usage`, "Not built: money"). Every page splits by
source (sessions, bots) and totals both. The Bots tab shows a bot's own
cost; the AI tab shows it beside the sessions'.

**Efficiency**, on Overview: the cache hit rate (cache reads as a share
of input) and tokens per message. These are cheap, honest signals of
whether long sessions are paying for their context.

**Needs new data:** per-account plan readings wait for accounts
(`../sessions/multi-account.md`), as `analytics.md` §9 says. Agents other
than Claude Code and Codex, and cloud sessions, report no tokens yet.

## 6. GitHub

Today's pull request analytics (`../pull-requests/pull-requests.md` §5),
moved, then widened with what Oppenheimer already stores about CI and
sessions.

**As it is, moved:** created and merged, reviewed by you, median wait for
review and time to merge (agents and people apart), merged by lane, and
what holds the open ones. The read stays `GET /pulls/analytics` in the
pull-requests module. `/pulls/analytics` redirects to
`/analytics/github`, and the Pull requests sidebar's Analytics entry
links there.

**The read changes shape.** `GET /pulls/analytics` takes only
`range=week|month|quarter` and has no project. To share the tabs' range
and project filter, it takes the same presets (today, 7, 30, 90 days) and
an optional `projectId`, which it resolves to the project's repositories
(`project_repository`). That API change is part of slice 2.

**Added from data we keep:**

- **CI**: diagnosed failures by check, the share diagnosed as flaky, and
  the root causes, from `pull_request_ci_finding`. A row is a diagnosis
  that a person or a bot recorded, one per check and head commit, so this
  counts the failures someone looked at, not every red run. The tile says
  "diagnosed". It answers which check wastes the most of your time.
- **The agent funnel**: pull requests a session followed (`pull.watched`
  in the session's log, which is kept, unlike `work_session.watchedPulls`,
  which a close clears), and the share of them merged. This is the
  "Agents" group §5.2 planned. Sessions that pushed without opening one
  wait for the push report of §4.
- **Review sessions**: pull requests reviewed in a session
  (`pull_request_review_session`), and how long each review took, from
  its creation to the session's first `session.stopped` or
  `session.closed` in its log. `work_session.stoppedAt` cannot say: a
  restart clears it, and a review left open never gets one.

**The limits it keeps:** pull requests are read live from GitHub, not
stored. A range reads at most 150 closed pull requests and says so, and
webhook history (`inbound_event`) is kept 30 days. The 90-day backfill and
the `pull_request_event` table of §6 are what would lift both. They are
the largest build in this note, so they are not in its first slices
(§8).

**Out on purpose:** lines changed per person and commit counts measure
typing, not work (§5.3).

*Update 2026-12-19:* the console's Pull requests section is removed
(`../pull-requests/pull-requests.md`), so there is no `/pulls/analytics`
redirect and no Pull requests sidebar to link from. The GitHub tab is the one
place these figures show; the read is still `GET /pulls/analytics`.

## 7. Bots

What the bots did, mostly while you were away. The facts are in
`bot_turn` (status, origin, failure, model, tokens, plan limits, start and
end), `bot_model_call`, `bot_approval`, `bot_question`, `bot_goal`,
`automation_run` and `artifact`. But the bot tables are a chat's working
state, not its history:

- Clearing a bot's chat deletes its turns, approvals, questions, messages
  and model calls (`../bots/bots.md`, `/usage`: "Clearing the chat clears
  both").
- `bot_goal` holds one row per bot, deleted when the goal ends or is
  replaced. How a goal ended survives only as a chat line.

A range read over them undercounts after every clear. So **the bots keep
a ledger**: rows written as a turn, a decision or a goal ends, holding
counts and outcomes only, nothing of the conversation, and not deleted
with the chat. They go when the bot is deleted, which ends its history.

| Table | Key | Columns |
|-------|-----|---------|
| `bot_usage` | `(botId, hourStart, origin, status, failure, provider, model)` | `turns`, `messages` (the turn's assistant messages in the chat, its `bot_message` rows with role `assistant`; a session counts model responses instead, so a bot's figure is drawn beside a session's, not summed into "tokens per message"), `activeMs`, fresh input, output, cache read and cache write tokens (fresh input is the turn's input less its cache reads and writes, as sessions count it); model calls outside turns as origin `background` |
| `bot_tool_usage` | `(botId, hourStart, tool)` | `calls`, `errors`; a bot's tools are its own, recorded bare (the engine strips `mcp__oppenheimer__`), so Tools shows them under no MCP server |
| `bot_turn_time` | `turnId` (no foreign key, so it outlives the turn) | `botId`, `automationRunId` (null for a turn no automation ran), `origin`, `status`, `failure`, `startedAt`, `activeMs`, so a turn's time has a median and a run's outcome survives a clear |
| `bot_decision` | one row per approval, question or form | `botId`, `tool`, `kind`, `outcome` (the approval's, question's or form's own final status, `failed` and `dismissed` included), `askedAt`, `decidedAt` |
| `bot_goal_end` | one row per goal that ended | `botId`, `ending`: met, stopped, cleared, exhausted or replaced (a reviewer's "impossible" pauses the goal rather than ending it), written by every path that ends a goal (a chat clear deletes the goal with its turn, so the clear writes `cleared` in its transaction; a replacement deletes the goal with no ending today, and `end_goal` called from another turn ends it with a null ending, which is met), `continuations`, `tokensUsed`, `startedAt`, `endedAt` |

A turn is counted where it ends (`finish`). A queued steer that is folded
into the running turn did no work of its own and is not counted. A card
still waiting when its chat is cleared is deleted with its turn, so the
clear writes its `bot_decision` with the outcome `cleared`, and "Approvals
asked" stays whole.

Buckets are hourly, as the sessions' meters are, so a day in the reader's
zone sums cleanly; `failure` is the turn's closed reason, empty unless the
turn failed.

The turns, cost, tool calls, decisions and goals read the ledger. It
counts from the day it ships, and a backfill from the rows still held
fills in the time before, skipping the steers folded into another turn. Two figures read other tables. Automation runs
read `automation_run`, kept 180 days, longer than the longest range. A bot
run's outcome is read live from its turn today, and a cleared chat nulls
`botTurnId`, leaving the run reading as running. So the run history reads
a bot run's outcome from `bot_turn_time` by `automationRunId`.
Artifacts read `artifact`, which counts only the artifacts not deleted,
and the tile says "kept".

**Tiles:** Turns · Ended well (completed, against failed and cancelled) ·
Cost at API prices · Approvals asked · Median time to decide ·
Goals met · Automation runs · Artifacts made.

**Charts:**

- **Why bots woke**: turns per day by origin (your message, a routine, a
  subscription, a goal, a loop, Telegram, WhatsApp, Slack, GitHub). It
  shows how much of the bots' work you did not ask for in the moment.
- **How turns end**: completed, cancelled, and failed by reason (usage
  limit, credential, context, time limit, …). The reasons are a closed
  set, so each one maps to a fix ("credential: reconnect the account").
- **Waiting on you**: approvals and questions asked, the share approved,
  and the median time to decide, by tool. A tool approved every time is
  a candidate for "auto". The tab says so, and links to the bot's
  permissions, for a tool the person can allow: one decided call by call
  (merging, sending mail) never stands, so it is never named.
- **Automations**: runs per day, dispatched, skipped (with the reason) and
  failed, by automation. This is `GET /automation-runs/history`, moved
  here. An automation runs a bot or a session. Both are counted here,
  since an automation is work you set up to run without you. The session
  runs also show on Sessions, as starts with origin automation.

**Table:** by bot: turns, ended well, tokens, cost, tool calls, approvals,
median turn time (`bot_turn_time`). A row opens the bot.

**Needs new data:** the ledger above. Tool calls exist otherwise only
inside `bot_message.steps`, as JSON, which a range read would have to scan,
and which a clear deletes. Skill use is counted nowhere. A `skill` column
on `bot_tool_usage` (the skill tool's argument) would count it, but that
is left for later.

## 8. The slices

Each slice is one pull request; each ships on its own.

| # | Slice | Holds | New data |
|---|-------|-------|----------|
| 1 | This note | The tabs and their questions | — |
| 2 | The tab shell | `/analytics/<tab>` with the shared range and project filter; today's screen as AI → Overview; today's PR analytics as GitHub, with the redirect; `GET /pulls/analytics` takes the shared presets and `projectId` | — |
| 3 | Work | Its read in the tasks module, over `plan_event`; the tab. Plan's Stats chart links to it | `plan_event` kind `focused` |
| 4 | Sessions | Agent time and waiting on you from `work_session_event`; the tab | — |
| 5 | The bots' ledger | `bot_usage`, `bot_tool_usage`, `bot_turn_time`, `bot_decision`, `bot_goal_end`, written by every path that ends a turn, decision or goal; backfilled from the rows still held; the automation run history reads a bot run's outcome from it | the five tables |
| 6 | AI pages and Bots | Models, Tools and Limits; `GET /v1/analytics` adds the ledger's rows and splits by source; the Bots tab over the ledger | — |
| 7 | GitHub widened | CI findings, the agent funnel and review sessions | — |
| later | Data | Host connect history; a runner report of prompts and pushes; skill counters; the stored pull request history of `../pull-requests/pull-requests.md` §6 | each its own |

As built (2026-12-06), slice 2: `/analytics` is a layout with one header
(the title and the shared range), then the tab's page. The tabs are rows in
Analytics' sidebar, as Plan lists its views, each a link with
`aria-current` when shown (at the owner's word, 2026-12-06, in place of pill
tabs under the header). Only the built tabs are
drawn: AI (`/analytics/ai`, the screen as it was, with its `?group=`) and
GitHub (`/analytics/github`, the pull request analytics). `/analytics`
opens the tab last used on this device, AI the first time.
`GET /pulls/analytics` takes `today` beside week, month and quarter, and the
GitHub tab maps the shared range onto them (7 days a week, 30 a month, 90 a
quarter). Today is the reader's calendar day on both tabs: the console sends
its zone (`timeZone`, default UTC), and the pull request read runs from that
zone's midnight to now, against the whole day before, drawn as that one local
day, so its bar is its figure. `/pulls/analytics` redirects to the GitHub tab with its old range,
and the Pull requests sidebar's Analytics links there. The default range of
the GitHub tab is now 7 days, the tabs' default, where it was a month. The
project filter is not in this slice: it moves to a slice of its own, since
the AI read already takes a project and the pull request read does not yet.

As built (2026-12-07), the project filter: the Analytics header has a
Project picker beside the range on every tab that has projects (Bots, when
it comes, has none). The pick is `?project=<id>` in the address and is kept
when switching tabs. The picker reads the project list on its own, so a tab
never waits for it, and a link to a project the list no longer holds
(archived, deleted, another workspace's) is dropped and opens on All
projects; "No project" picks the unassigned sessions. On AI the read and
the year of activity follow the project. `GET /pulls/analytics` takes an
optional `projectId`, resolved through the projects module's scoped lookup
to the project's repositories (matched by GitHub id), and counts only the
watched ones among them; a project the caller cannot see is `PROJECTS_001`,
drawn as "Project not found" with a way back to all projects. A project
with no repositories, or none of them watched, answers an empty period
without asking GitHub and says which. AI does not yet say the bots are left
out, since its read holds no bot rows until slice 6.

As built (2026-12-07), slice 3: Work is `/analytics/work`, first among
Analytics' tabs, and reads `GET /v1/plan/analytics` from the tasks module
over the shared range and project; it needs `sessions:read` as well as
`tasks:read`, since it shows the attended time and cost of the tasks'
sessions. Everything is counted from `plan_event`, attributed to where the
task was filed when the change happened, so deleted tasks still count.
`plan_event` gained the kind `focused`, written on every move of a task's
To do day or off-To do flag with the day and flag before and after; it wakes
no bot, and the To do chart counts from the workspace's first `focused` row
and says "Measured from". A task is planned for day D when its focus day or
due day was D and it was not off To do, read at the end of D or just before
it was completed. Cycle time runs from creation to each completion (lead
time), as median and p75. "Where tasks wait" takes each column's median time
by the week a task left it; a task still in a column counts once it moves. A
slip is a due date moved later or removed, or a milestone retargeted.
Milestones project 100% at the last 28 days' pace against their target, late
ones first, as a list. Cost per completed task is the API-price cost, within
the range, of the sessions linked to the tasks completed in it, divided by
those tasks. Throughput is grouped bars (the design system has no stacked
bar), one per week above 14 days. Plan's Stats links to the tab for its
project.

Since 2026-12-19 the Work tab counts every task the range touches: the read
walks them by id, 1,000 at a time, each batch's log and rows read together,
instead of following at most the first 2,000, so its figures are no longer
short for a busy workspace and the "the figures count the first 2,000"
callout is gone. Every list of ids it reads (tasks, the sessions' tasks, the
milestones the rows name) is read 1,000 at a time. The open milestones are
no longer cut at 20 ("and n more") or read only 500 at a time:
`GET /v1/plan/analytics` sends only how many are open, and the Milestones
panel reads `GET /v1/plan/analytics/milestones?from&to&timeZone&projectId?&page&limit`
(10 a page by default, at most 50), every milestone with tasks not all done,
late ones first, then by target date (none last), name and id, ordered and
cut in SQL with each milestone's pace over the 28 days to `to`; a page past
the end answers the last one. It needs `sessions:read` and `tasks:read`,
as the tab does. The panel's page is `?page=` in the address, with the
pager the AI and Sessions tables use ("1–10 of 23").

As built (2026-12-07), slice 4: Sessions is `/analytics/sessions`, listed
before AI, and reads `GET /v1/analytics/sessions`, which needs
`sessions:read` and `tasks:read`. The read lives in the analytics module,
which composes reads across modules, because sessions per task and cost
cross the tasks module, which already imports sessions. Its rows come from a
new sessions-module port that reads the workspace's sessions that lived in
the range (until 2026-12-19 at most 500, the most recently active; now
every one, read 500 at a time) with
their `agent.observed`, lifecycle and `pull.watched` entries, plus each
session's last state, last request or retry and last other lifecycle entry
before the range. A pure sessions policy turns those
into working, waiting-on-you and idle time, clipped to the range and to now
and split at the reader's midnights. An observed state lasts until another
state, or until a stop, failure, close or new start; a repeated state is a
heartbeat. An answer is a wait that began in the range and ended with the
agent working again; it is booked to the day and hour it began, as median
and p75, and the slowest hour needs three answers. Attended time and cost
come from the AI read's per-session figures; an unmetered session's cost is
unknown, not 0. A session whose agent reported no state is "not reported",
and the tab says it does not count your prompts, pushes or host uptime.
Restarts count `session.restarted`, which a host reboot also writes. A
failed start is a `session.failed` after the last request or retry and
before its agent was observed in any state but `unknown` (2026-12-07):
`session.started` is no evidence, since the runner writes it once the
terminal exists, before the clone, the worktree and the agent's launch. A
failure after a restart is a run that failed. Agent
time is an area chart, as on AI. The range is at most 90 days.

Since 2026-12-19 the Sessions tab's figures count every session that lived
in the range: the read walks them by id, 500 and their log entries at a
time, so the totals and the charts no longer cover only the 500 most
recently active, and nothing on the tab says a number was cut.
`GET /v1/analytics/sessions` sends the figures alone; the table under them
reads `GET /v1/analytics/sessions/breakdown?from&to&timeZone&projectId?&group&page&limit`,
one page of sessions, tasks or projects from the same rows, the ones that
kept agents blocked on you longest first, then working longest, then by id,
so a row sits on one page only, with the total of rows; a page past the end
answers the last one. Both need `sessions:read` and `tasks:read`: the
figures count the tasks holding the sessions, the table names them. The
page is in the address, as on AI's Overview.

Since 2026-12-19 AI's Tools page no longer receives every tool to rank and
slice in the browser. `GET /v1/analytics/tools` sends the figures, the MCP
servers and the two ranked lists, ranked over every tool in the range: the
eight tools that grew most against the range before (a new tool by all its
calls) and the eight with the highest failure rate among those with at least
five reported calls and a failure, the rate over the reported calls only.
The table of every tool reads
`GET /v1/analytics/tools/breakdown?from&to&timeZone&projectId?&page&limit`,
one page from the same report, most calls first, then by name and source, so
a tool sits on one page only, with the total; a page past the end answers
the last one. Both need `sessions:read` and `bots:read`. The page is in the
address.

As built (2026-12-07), slice 5: the bots keep the ledger in its five tables,
each with a composite foreign key to the bot (deleted with it) and none to
the turn, card or goal it records, so a cleared chat keeps it. `bot_usage`
and `bot_tool_usage` are bucketed by the UTC hour the turn ended; `bot_usage`
holds fresh input beside the cache counts, and model calls outside a turn
count under origin `background` with no turn. `failure` is empty unless the
turn failed. `bot_turn_time` keeps one row per ended turn, with a null
`startedAt` for a turn cancelled while queued (counted as a turn of no time),
and the routine run it served; the run history reads a bot run's outcome
from it, so a cleared chat no longer leaves a run reading as running. A
decision's row is written when its card leaves pending and updated by a later
transition; ranges read it by `decidedAt`. Every row is written in the
transaction that ends the turn, card or goal: a chat clear records its
waiting cards and its goal as `cleared`, a replaced goal as `replaced`. The
migration backfills from the rows still held, skipping folded steers; goals
that ended before the ledger, and runs whose chat was cleared before it,
cannot be recovered. Tool steps inside `delegate` are not counted apart, and
skills are not counted.

As built (2026-12-07), slice 7: below GitHub's own figures, the GitHub tab
draws three panels from what Oppenheimer keeps, over the same watched (or
project) repositories and the same window, in the one `GET /pulls/analytics`
read. **CI failures diagnosed** counts the `pull_request_ci_finding` rows
first filed in the period: the count, the share called a flake (`unsure` is
not), the checks that fail most, a ring of causes, and the newest ten, each
opening its pull request. **Pull requests your sessions followed** reads
`pull.watched` (`watch: true`) through a sessions-module port and matches
each, by repository id and number, against the closed pull requests the live
read took; one not among them (still open, or past the 150 cap) is counted
apart, and the merged share reads "at least" when the read was capped.
**Review sessions** counts the reader's own reviews started in the period,
each timed from its start to the first stop or close in its log, as median
and p75, with open reviews counted apart. **Changed 2026-12-19:** every
review of the period is counted and timed, read 500 at a time newest first
on a keyset cursor, instead of the newest 500 with "Counted from the 500
newest review sessions"; the panel lists the newest ten and "And *n* more
in this period", and the answer's `complete` flag goes. CI and follows count the
workspace; reviews count the reader, as For review does. The window is the
tab's own (rolling 7, 30 or 90 days; today the reader's day), and the new
figures carry no comparison with the period before. A share or time over
nothing is drawn as unmeasured. A partial index on `work_session_event`'s
`pull.watched` rows keeps the follow read off the rest of the log.

As built (2026-12-07), slice 6, AI: four pages under `/analytics/ai`,
Overview, Models, Tools and Limits, listed as rows indented under AI in
Analytics' sidebar, each keeping the range and the project. `GET
/v1/analytics` reads the bots' ledger through the bots-chat module's read
port beside the sessions' meter: every spend total counts both sources and
carries a `bySource` split, priced with the same `costOf` on fresh input,
while time and the plan's share stay the sessions'. Since its totals hold
the bots' spend, it now needs `bots:read` beside `sessions:read` and
`tasks:read`, as `GET /v1/analytics/tools` does. A bot's chat messages are
drawn beside the sessions' model responses, never added to them; tokens per
message is a sessions-only figure that includes cache, and the cache hit
rate is cache reads as a share of all input. With a project picked the bots
are not read and each page says "Bots have no project: they are left out".
Overview and Models share one request. Tools reads `GET
/v1/analytics/tools` (calls and failures by day, per MCP server, per source,
against the range before; a bot's tools under no MCP server). Limits reads
`GET /v1/analytics/limits`, over the sessions' `plan_limit_sample` only and
for every account whatever the project: curves with resets marked, the
windows that reached 100%, and this week's pace with when it runs out at
that pace ("Not this week" when it lasts, a stated reason when it cannot be
measured). The charts draw no line where nothing was read: the design
system's line and area charts gained gaps for that, so a window before its
first reading, or a day a model took no input, is not drawn as 0.

As built, a pace whose run-out date is already behind the last reading reads as not measured ("stale"): a week never seen at 100% is not drawn as having run out on a date that passed unread.

As built (2026-12-07), slice 6, Bots: `/analytics/bots` is the last tab,
with no Project picker. Its one read, `GET /v1/analytics/bots` (it needs
`bots:read`, `automations:read` and `artifacts:read`, at most 90 days), is
composed in the analytics module from the bots' ledger, every automation's
runs and the artifacts kept; it sits under `/analytics` because
`/bots/:id` would take the word `analytics` for an id. Turns, cost, tool
calls, cards and goals count where they ended, in the reader's calendar
days. Cost is priced with the shared table, and tokens of a model with no
price are left out and named. Ended well is completed against cancelled and
failed. Approvals asked counts permission cards; questions and forms are in
the detail and in Waiting on you. The time to decide is the range's own
median and p75 over the cards a person answered, so expired and cleared
cards are left out, and an approval that later failed counts as approved.
Waiting on you lists each bot's cards by tool, and names a permission
approved every time, three times or more, as a candidate for auto, with a
link to that bot's permissions. Since 2026-12-07 only a tool Permissions
lets the person set to Allow is named: one decided call by call
(`perCallOnly`, such as `merge_pull_request`, `send_mail` or
`submit_in_browser`) is not, however often it was approved. The analytics
module reads which tools those are from the bots' tool catalog, through a
port the bots-chat module exports, so a new tool needs no list kept here. Automations counts bots' and sessions' runs
per day as dispatched, skipped (with the reason) or failed, a bot run's
outcome read from the ledger. The Artifacts tile shows only while the
artifacts feature is on. With no bot and nothing counted, the tab says what
bots are for and offers New bot.

As built (2026-12-07), slice 8, KPI tiles: every tab leads with one design-system tile, `KpiTile`, in the style the owner picked. Its header is a small icon and the label in an accent colour. The colour names the figure's family, one chart colour per family across all tabs: time blue, outcomes teal, activity violet, tokens and cost green, the plan's limits amber. The labels use ink tokens (`--chart-N-ink`) that read at 14px in light and dark. The figure sits directly under the header, never wraps, and carries a short muted unit ("total" for a summed figure that has a line, "points" for the plan). To its right, a sparkline draws the figure's days from what the tab's read already returns: a thin line with a fill fading down, a gap for a day not measured where the read carries one (the plan's limits, the time to answer), a dot for a lone day, a flat line for all zeros. A tile too narrow for both (two to a row on a phone) puts the sparkline under the figure, decided by the tile's own width. Medians, current counts, projections and figures not measured have no sparkline, and neither do GitHub's three tiles, whose read has no per-day series for them. Each tab's loading state draws the same shape. No comparison is drawn, except the change against the previous period that the GitHub tab has always shown and the new tools on AI's Tools page.

## 9. Questions for the owner, with the default taken

- **Which tab opens first?** Default: the last one you used, AI the first
  time.
- **Do the bots count in AI's totals?** Default: yes, split by source,
  so "what the AI costs me" is the whole bill.
- **Does Plan's Stats go?** Default: it stays on the project page as a
  summary, and its charts link to Work, which supersedes them. It does
  not move, since a project page without its numbers would be a step
  back.
- **Stored pull request history now or later?** Default: later. Every
  GitHub number above works with the live read and its 150-PR cap. The
  stored history matters once a quarter's range is regularly cut short.
- **An Overview tab across all five?** Default: no. Each tab already
  opens on its headline. A page of everyone's headlines would be a sixth
  thing to keep in step.
