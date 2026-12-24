# Analytics: your time, the agents' tokens, their tools and models

Proposed 2026-12-04 at the owner's request, an epic in five stacked pull
requests (§8). The owner wants four answers:

1. **How long a task takes me.** How long a session's tab was open, and
   how much of that time they were really there, rolled up by task and by
   project.
2. **What the tokens cost.** Each session's spend as a share of the plan
   (the subscription), and what the same tokens would cost at API prices.
3. **What the agents do.** Which tools they call, how often, how often a
   call fails.
4. **Which models.** Which models do the work, by tokens and by cost.

Decided with the owner on 2026-12-04:

- **Being there means the tab is in front and you touched it lately.**
  Attended time is time when the session's tab is visible and focused and
  the person typed, clicked, scrolled or moved the pointer in the last
  60 seconds. Open time is time when the tab is visible, whatever the
  person does. The 60 seconds is the person's own setting, under Settings
  → Profile (§3).
- **The plan's share is the CLI's own figure.** It is how far the plan's
  5-hour and weekly limits moved while the session worked, read from what
  Claude Code and Codex report about their own limits (§4). It is not a
  guess from a price.
- **Analytics is a screen of its own**, a rail item beside Plan (§6). Plan's
  Stats keeps its task charts.
- **Stacked pull requests**, one layer each (§8).

## 1. What exists to build on

The runner already reads all of it. The API keeps almost none of it.

| Fact | Where the runner has it | Kept by the API today |
|------|-------------------------|-----------------------|
| Tokens per assistant message: input, output, cache read, cache write, and the model | Claude Code's transcript, one JSON line per message (`transcript/claude_chat.go`); Codex's rollout, `token_count` events with `last_token_usage` (`agents/codex/usage.go`) | Only for headless turns (`session_turn`, `turn.ended`). Interactive sessions in tmux report nothing |
| Tool calls: name, input, result, error | The same transcript lines (`tool_use` and `tool_result` blocks) | Nothing |
| Plan limits: the 5-hour and weekly windows, % used, when each resets | Claude Code's status line payload, saved per conversation by `runner statusline` (`transcript/status.go`), attached or not; Codex's `rate_limits` | Nothing |
| The session's project | — | `work_session.projectId` |
| The session's tasks | — | `task_session` (a session can serve several tasks) |
| The person's presence in the tab | The console: `use-read-on-open.ts` already knows when a session's pane is drawn and in front | Nothing |

The chat a browser sees is passed through the relay and never stored
(`attachment.chat`), and the runner follows a transcript only while a
browser is attached. So the API can know nothing of a session nobody
watched. That is the gap §2 closes.

## 2. The runner reports usage, attached or not

**A meter per session, on the host.** For every live session whose agent
writes a transcript the runner can read (Claude Code and Codex today), the
runner tails the transcript, whether or not anyone is attached. It keeps
running totals in memory, bucketed by the hour of each line's own
timestamp:

- **Tokens per model:** input, output, cache read and cache write, and the
  number of assistant messages. Claude Code writes one line per content
  block of a message, each repeating the message's usage, so a message is
  counted once by its id. A subagent's transcript is the session's work
  too: its lines count with the session's, under the subagent's model.
- **Tool calls per tool:** calls, and calls whose result is an error. An
  MCP tool is kept under its full name (`mcp__server__tool`); the screen
  groups by server.
- **A forked conversation counts only its own work.** A fork in Codex
  (`/fork`, or a subagent given its parent's history) carries its parent's
  running total on, and may open with a copy of its parent's lines. The
  meter skips the copy and counts from where the fork began, by the marks
  Codex leaves; a Codex older than 0.153 leaves none, so there the copy is
  what was written in the file's first two seconds. Tokens Codex wrote to
  the cache are kept apart from plain input, as they have their own price.
- **The plan's limits:** each status the agent reports, as a sample of
  the 5-hour and weekly windows (% used, when each resets).

**Cumulative, so a resend is harmless.** Once a minute, for each bucket
whose totals changed, the runner sends the bucket's totals so far, not
what changed since the last send. The API replaces the row it has for
that session, hour and model (or tool). A report sent twice, or out of
order, changes nothing: an older total never replaces a newer one,
because the totals only grow within a bucket. A runner that restarts
reads the transcripts again from the start and sends the same totals.

**Unless it learned to count better.** Then a total may come out lower,
which keeping the greatest would refuse. A report says which way it was
counted (`counting`, 1 when absent): a bucket counted a newer way replaces
the stored one, a bucket the newer way leaves empty is sent as zero and
removed, and an older way's late report changes no row already corrected (a
removed one it can bring back, until the newer runner reports again).
Codex's is 2. A file is
reported only once it was read to its end, so half of a long one never
replaces a whole count, and a new link has the totals sent whole again (at
most once an hour), so a runner updated before the control plane still
corrects what the older one acknowledged. Only what
a runner still reads is corrected: a session closed before the update keeps
the figures it had.

**On the link, as session events.** The report rides `events.append`
(acked, resent until acked, 8 KB a payload), as a new kind,
`usage.reported`. A control plane that does not know the kind keeps it as
an event and moves on, so a runner can ship it before the API reads it.
One that does takes the reports out of the batch before the session's
log sees it: a report a minute would grow the log by a row a minute and
move the session's last event each time. It checks each against the host
that sent it, as the log does, and refuses one that does not parse. A
report that would pass 8 KB is split across events by bucket. The payload
is defined once in `packages/shared/src/protocol/`, and the Go side is
generated from it, as `turn.ended` is.

**Nothing of the conversation leaves the host** for this. The report has
counts, model ids, tool names and limit percentages. No prompt, answer,
tool input or tool output.

**Storage**, in the sessions module, one row per bucket:

| Table | Key | Columns |
|-------|-----|---------|
| `session_token_usage` | `(organizationId, sessionId, source, hourStart, model)` | `messages`, `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens` (`bigint`), `counting`, `updatedAt` |
| `session_tool_usage` | `(organizationId, sessionId, source, hourStart, tool)` | `calls`, `errors` (null where the agent does not say), `counting`, `updatedAt` |
| `plan_limit_sample` | `(hostId, agent, window, observedAt)` | `organizationId`, `usedPercent` (`numeric(5,2)`), `resetsAt` |

`source` is the transcript file (the conversation, or a subagent's own
file), because each file's totals grow on their own: two files summed into
one row would let one file's resend lower the other's share. Each column
keeps the greatest value it has been sent, counted the same way. A session's project and agent
are read from the session when the screen asks, not copied onto each row:
the project a session belongs to is the one the screen files it under.
Indexes are `(organizationId, hourStart)` on the two usage tables, for
the ranges the screen reads. A row is deleted with its session
(`ON DELETE CASCADE`). Samples are kept 400 days, longer than the screen's longest range (§7), so
a range never reaches past them; deleted a batch at a
time by the write for the same host. A headless turn's usage
stays on `session_turn` as today, and the analytics read adds both.

## 3. Time: open and attended, measured in the console

**What counts.** While a session's pane is drawn:

| Clock | Runs while |
|-------|------------|
| **Open** | the tab is visible (`document.visibilityState === 'visible'`) |
| **Attended** | the tab is visible, the window has focus (`document.hasFocus()`), and the last input (key, pointer down, wheel, pointer move, touch) was at most the person's idle threshold ago |

The idle threshold defaults to 60 seconds and goes from 15 seconds to
10 minutes. It lives in `user_settings` (`attentionIdleSeconds`) and is
set in a Time tracking section of Settings → Profile
(`PUT /v1/profile/attention-idle`, its own route beside the preferences'
replace), so every browser the person signs in with uses the same one. Attended time stops at the last input plus the
threshold, not at the moment the check notices, so a person who walked
away is not credited for the minute it took to find out. Input is heard
in the capture phase, because the terminal stops its keys from bubbling. An
interval of more than a minute between two of the clock's ticks counts
nothing: its timer did not run, so the machine slept or the page was
frozen, even with the tab still in front.

Input inside the session's Browser tab (an iframe from another origin)
does not reach the console's document. While that frame has focus the
window still has focus, so the clock keeps running until the threshold
runs out. That is accepted for now.

A session drawn on an Inbox card counts nothing: the card is a glance at
it, not work in it. The full pane and the side pane count.

**Sent as spans, cumulative.** Each drawing of a pane is a span with an
id the browser makes. Every 30 seconds while a clock moved, when the
pane goes, and when the tab is hidden or closed (`visibilitychange`,
`pagehide`), the console sends the span's totals for each hour that grew since it was
last sent, the
last of these as a `fetch` with `keepalive` so it outlives the page
(`navigator.sendBeacon` can only `POST`): `PUT /v1/sessions/{id}/attention/{spanId}` with
`{ buckets: [{ hourStart, openSeconds, attendedSeconds }] }`. The API
keeps the greater of what it had and what it got, so a retry or a last
send that races a regular one never counts twice. A span's buckets are
capped at the hours it could have lasted: an hour's seconds at most
3,600, attended at most open, 48 hours a send, each hour on the hour,
once, and no later than the server's current hour. A span with more hours
waiting than that (a pane open for days, or offline) sends the oldest 48 and
the rest with the next send. A failed send is not retried on its own: its
hours go out with the next one.

Two tabs on the same session in two windows, both visible, both count
their open time. Attended time cannot overlap that way, because only one
window has focus.

**Storage**, in the sessions module:

| Table | Key | Columns |
|-------|-----|---------|
| `session_attention` | `(spanId, hourStart)` | `organizationId`, `userId` (cascade with the account), `sessionId` (cascade, through `(organizationId, sessionId)`), `openSeconds`, `attendedSeconds` (`integer`, `CHECK` 0–3600 and attended at most open), `createdAt`, `updatedAt` |

Index `(organizationId, hourStart)`, plus one for each foreign key. A
session's project is read through the session, not copied onto each row,
so a session moved to another project takes its time with it. A span is
the person's own: the `PUT` answers a span id another person, or another
session, wrote as not found and writes nothing.

**Per task and per project.** A session's time is its task's time. A
session serving two tasks counts in both, and the task table says so. A
project's time is the time of its sessions.

## 4. The plan's share

The plan's limits are per account, not per session: every session on the
same Claude account moves the same weekly percentage. So a session's
share is worked out, not read:

1. For each account (the host and agent the samples came from, until
   accounts exist, `../sessions/multi-account.md`), take the weekly
   window's samples in order. A rise above the highest sample of the
   window so far is that much of the week spent in that interval. Every
   session on the host writes samples, and an idle one can write the lower
   figure it last heard, so a drop is a reset only when the window's reset
   time moved on (for an agent that gives no reset time, any drop); a lower
   figure of the same window moves nothing. Never negative spend.
2. Split each rise among the sessions on that account that worked in the
   interval, by their API-equivalent cost in it (§5). A session that did
   all the work gets all the rise. Tokens are kept by the hour, so the
   interval is the hour of the later sample: the rise goes to the sessions
   that worked in that hour. When that hour saw no work (the status line
   reports a rise just after its tokens' hour ends), it goes to the hour
   before; when neither did, it is dropped rather than charged to anyone.
   When nothing in the hour has a price, it is split by tokens instead.
3. A session's share is the sum of its parts. The same for the 5-hour
   window.

The three steps are one pure function of the samples and the sessions'
costs per interval, in the analytics module's domain, which every read
calls. It is worked out on read, not stored when a sample arrives: a
sample and the tokens spent before it come in separate reports, so a split
made at the sample would often be made before its interval's tokens had
arrived, and would have to be redone when they did. Samples are kept as
long as the longest range the screen asks for, so a share is never cut
short by retention; before an account's first sample it is blank, the same
as for an account that reports none.

So the screen can say: "this task used 3.2% of your week, 41% of a
5-hour window". Where no samples exist (an API-key account, an agent that
does not report limits) the share is blank, never zero. The screen says
why.

## 5. The API price, from a table we keep

The decision of 2026-10-13 (`../plan/plan-milestones-stats-accounts.md`
§4) was to keep no price list: cost was the agent's own `costUsd`, which
headless turns report. The owner now asks what interactive sessions on a
plan would cost at API prices. No agent reports that, so this changes the
decision: **the API-equivalent cost is computed from a price table in
`packages/shared`** (`MODEL_PRICES`), per model id, input, output,
cache read and cache write (5 minutes) per million tokens, each row with
its source and the date it was read. It lives at
`@oppenheimer/shared/pricing`, keyed by the undated, lowercased id
(`claude-sonnet-4-5-20250929` reads `claude-sonnet-4-5`); a model priced in
tiers by context length takes its lower tier, as Haiku 5.5 does. Since
2026-12-23 the table covers every model the bots, Codex and Antigravity
offer, read off each provider's own page: OpenAI, Google (Gemini 4 Neon
among them), xAI, Z.ai, DeepSeek, Moonshot and Meta beside Anthropic. A test
fails when a picker gains a model with neither a row nor a place on the
list of those with no published price (Grok Build 0.1 today). DeepSeek is
at its off-peak rate, and a price on offer until a date is the one after it.

- A model missing from the table has no price. Its tokens are counted,
  and its cost is shown as "no price" rather than guessed. The screen
  lists the unpriced models so the table gets the row.
- **One cost rule, for every read.** `costOf` in `packages/shared` is
  the only way a dollar figure is made: a turn's reported `costUsd` when
  the agent gave one (headless turns), otherwise the table's price for its
  tokens, otherwise no price. Analytics and Plan's Stats both call it, so a
  turn is priced the same way on both screens (a turn that reports tokens
  but no cost gets the table's price on each), and a later screen or bot
  that wants a cost calls it too. Plan's Stats keeps a turn's reported
  cost and adds the table's price for the tokens of turns that reported
  none.
- A total over tokens none of which has a price is "no price"; a session
  with no tokens costs 0 and does not turn that into $0.
- It is an estimate, and the screen says "at API prices". It ignores
  batch and fast mode, long-context tiers, and the 1-hour cache write.

## 6. The screen

A rail item, **Analytics**, at `/analytics`, beside Plan. One range
control (today, 7 days, 30 days, 90 days, each ending today; every figure
against the range of the same length before), and four sections:

| Section | Shows |
|---------|-------|
| **Time** | Attended and open hours over the range, by day; attended as a share of open; the sessions and tasks you spent the most time on |
| **Tokens and cost** | Tokens by day by model; API-equivalent cost; the plan's weekly and 5-hour share; the most expensive sessions |
| **Models** | Each model's share of tokens and of cost, messages, sessions that used it |
| **Tools** | Calls by tool (MCP tools grouped by server), error rate, the tools that grew most against the previous period |

A table under them, by project, task or session (a toggle): attended
time, tokens, cost at API prices, weekly share, tool calls, and how many
sessions a project or task counts; a session's row opens it. The table by
project stands in for a project filter. A range where nothing was measured
says so, and why: time counts only while a session's page is in front, and
tokens only once a runner reports them. A cost with no price reads "No
price" and names the models; a plan window no account reports reads "Not
reported", never 0.

As built (2026-12-04): the range is the four presets, not a month or a
custom range, and the session pane's Usage line below is not built yet.

As redesigned (2026-12-04), at the owner's word that the first screen was
not striking enough: it opens on four large figures (attended time,
tokens, cost at API prices, weekly points) over a quieter row (open time,
the 5-hour window, tool calls, messages). Then comes **Activity**, the last
52 weeks whatever the range: tokens day by day as a grid of dots, the
longest and current runs of active days (a day with tokens or attended
time; the current run survives a today with nothing yet), the active days
and a bar per week. It is a read of its own, without the comparison, so
the range draws first. Then the three busiest models ranked with their
agent's mark, every model's share of tokens as a ring, and the hour of the
day the agents write the most messages in, which the read answers as
`messagesByHour` in the reader's zone. Then time and tokens by day, the
tools, and the table.

Since 2026-12-06, at the owner's word that the large figures read as
busy: the headline is eight plain tiles, each a label over its figure.
The tiles are attended time, tokens, cost at API prices, weekly points,
open time, messages, tool calls and the 5-hour window. They sit four to a
row from a laptop width and two below it. A tile has no comparison, line
or detail: the header still names the range it is set against. A cost
with no price, or a window nobody reports, says so in the tile. The models
panel names the models that have no price. Pointing at an hour's dot on
the dial reads that hour and its messages in the dial's middle.

Since 2026-12-06 (proposed), Analytics is in tabs (`analytics-tabs.md`):
this screen becomes the AI tab's Overview page, at `/analytics/ai`, beside
Work, Sessions, GitHub and Bots.

On a session's own pane, the bar's menu gets a small **Usage** line:
attended time, tokens, cost at API prices, plan share. That way a
session's numbers are a click away without leaving it.

## 7. The read

One endpoint, `GET /v1/analytics?from&to&timeZone&projectId?&compare`,
in a new `analytics` module that owns no tables. It reads the sessions
module through a port (`SessionAnalyticsReader`) and the task links
through the tasks module's. Buckets are the person's days in `timeZone`,
grouped on read from the hourly rows (`date_trunc` on `hourStart AT TIME
ZONE`). In a zone whose offset is not a whole hour (India's +5:30,
Nepal's +5:45), an hour that straddles midnight is counted in the day it
starts in, so a day's edge can be off by up to 45 minutes; finer buckets
would fix it at four times the rows. Range capped at 366 days. Computed on read, no rollups, until a
measured query is slow. The scopes are `sessions:read` and `bots:read`,
since its totals hold the bots' spend; it names no task.

Where the range went is a second read,
`GET /v1/analytics/breakdown?from&to&timeZone&projectId?&group&page&limit`,
from the same sources: one page of sessions, tasks or projects, most
attended first (then most expensive, then by id, so a row sits on one page
only), with the total of rows. A page past the end answers the last one.
Its scopes are `sessions:read` and `tasks:read`, since its rows name tasks.

`compare` is off unless asked (`compare=true`), and reads the range of the
same length just before. Neither read cuts a list: the breakdown reaches
every session in the range a page at a time. Time is the reader's own; tokens, tools
and the plan are the workspace's, since an agent's work is nobody's
attention.

## 8. The stack

| Layer | Pull request | Holds |
|-------|--------------|-------|
| 1 | This note | The design, the decisions, the answers |
| 2 | The runner's meter | The transcript meter, `usage.reported`, the three tables and their ingestion |
| 3 | Time in the console | The pane's clocks, the attention `PUT`, `attentionIdleSeconds` in Settings |
| 4 | The read | `MODEL_PRICES`, the plan-share split, `GET /v1/analytics` |
| 5 | The screen | Analytics in the rail, the session's Usage line |

## 9. Later

- **Agent time**: how long the agent worked versus waited on you, from
  the session's state changes. It is a different question from the
  person's time, and the states already exist. It is not in this epic.
- **Other agents** (OpenCode, Antigravity, Grok…), as each one's
  transcript reader learns where it writes usage.
- **Cloud sessions** (`claude --cloud`, Codex cloud): their transcripts
  are not on a host. The extension reads them, so it could report them
  later.
- **Accounts** (`../sessions/multi-account.md`) make the plan's share
  per account rather than per host.
