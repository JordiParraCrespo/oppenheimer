# Inbox: one place for what needs you

The 2026-10-25 export draws an **Inbox** (`Brain.dc.html`):
a new first rail item with a bell, where sign-in lands. On the left, a
list of what needs you; on the right, a chat-shaped pane that brings
those things one at a time, each with the controls to answer it, and a
log of what you did. The owner set the first version on 2026-10-25:
**minimal, and only from what the system already knows** — no new way
for agents or sessions to post into it yet. The 2026-10-26 export adds
a menu on every row (Mark as done, Deprioritize, Snooze, Delete) and a
Snoozed list, and keeps the filter by project; §3 and §4 cover them.

The reasoning is in `../../research/focus-and-attention.md`: one place,
one thing at a time, most blocked first, instead of a person watching
every list.

## 1. What the first version shows

Four sources, each already in the API. The items themselves are not
stored: an item is there while its source says it needs you, and gone
when it does not. What is stored is only what you did to one (§3). A
workspace has one member today (`../foundations/auth.md`), so "workspace-wide" is
"yours".

| Item | Source | Needs you when | Answer in the Inbox |
|------|--------|----------------|---------------------|
| **A session waiting on you** | `GET /v1/sessions`, derived group `waiting-on-you` | the agent has been `blocked` 30 s or more (since 2026-11-23: is `blocked` and a second report confirmed it, see "A question reaches you in seconds"), the session `failed`, or it has been `starting` 60 s or more (`sessions/domain/session-group.policy.ts`) | **Open** the session. A Claude Code question is answered in its chat view (`#462`); the Inbox cannot show the question, see §3 |
| **A bot's approval** | `bot_approval` with `status = 'pending'`, at most one per bot | a bot stopped its turn on a tool the owner set to *ask* (`../bots/bots.md`) | **Approve / Deny** through the existing `POST /v1/bots/:id/approvals/:approvalId/decision` |
| **A pull request for you** (only once shown, see "Pull requests are opt-in") | `GET /v1/pulls?scope=requested`, and `scope=mine` with `blocker = null` | a review is requested of you, or your pull request can merge | **Merge** through the existing `POST /v1/pulls/:installationId/:githubRepoId/:number/merge` for a mergeable one; **Open** opens it in Pull requests, **View on GitHub** in a new tab |
| **An automation that failed** | `GET /v1/automation-runs?status=failed&window=24h` | a run failed in the last day | **Run again** (`POST /v1/automations/:id/run`); **Open run** |

**Order**, newest first, as a mail client lists: every kind together, by
when its wait began. A deprioritized item sorts after all of them and
reads *Low*. (Until 2026-11-03 the list ran most blocked first: approvals
and waiting sessions oldest wait first, then requested reviews, ready
merges and failed runs; see `product/decisions.md`.)

**Project.** Every item carries the project it belongs to, so the list
filters by project as the frame does, with a count beside each:

| Item | Its project |
|------|-------------|
| Session | `work_session.projectId`, set at creation; New session now picks it (or No project) in the 2026-10-26 composer |
| Bot approval | the project of the session it concerns (`bot_approval.sessionId`), else none |
| Pull request | every project holding its repository (`project_repository.githubRepoId`); none when no project holds it |
| Automation run | `automation.projectId` |

An item with no project shows under *No project*; one whose repository
two projects hold counts in both.

## 3. What you can do to an item

The row's menu, from the 2026-10-26 frame. These are the only things the
Inbox stores.

| Action | Effect |
|--------|--------|
| **Mark as done** | Hides this occurrence and adds a line to the log; under *Show done* until you leave |
| **Deprioritize** / **Restore priority** | Sorts it last and labels it *Low*; restore puts it back in order |
| **Snooze 1 hour** / **until tomorrow** | Hides it until then, in the **Snoozed** list with **Bring back** |
| **Delete** | Hides this occurrence for good, with no log line |

**An occurrence, not a thing.** A mark is keyed by the item *and* the
wait it answers, so a new wait comes back however the last one was
marked: a session by its id and the moment its agent became blocked
(`observedSince`), an approval by its id, a pull request by repository,
number and head commit (a new push asks again), a run by its id. Marks
whose source no longer needs you are simply never read; a nightly
sweep deletes those older than 30 days.

**Table `inbox_mark`** (`.agents/rules/database-design.md`): `id` uuid,
`organizationId`, `userId` (a mark is a person's, ready for shared
workspaces), `itemKey` varchar(200) (`session:<id>:<observedSince>`,
`approval:<id>`, `pull:<repoId>#<number>@<sha>`, `run:<id>`), `mark`
(`done | low | snoozed | deleted`), `until` timestamptz null (snoozed
only), `createdAt`, `updatedAt`; unique `(organizationId, userId,
itemKey)`, which is also the read's index.


## 4. The API: two small additions and the marks

The console composes the four reads, the way Plan's calendar composes its
layers (`../plan/plan-calendar.md`): no server-side join, and no table of
items. Three of the reads exist. Three things are missing:

1. **Pending approvals across bots.** Today only
   `GET /v1/bots/:id/approvals` exists, one bot at a time. Add
   `GET /v1/bot-approvals?status=pending` to `bots-chat`: the workspace's
   pending approvals on bots the caller may read, newest first, with the
   bot's name. It needs an index on `(organizationId, status, createdAt)`
   or a partial one on `organizationId` where `status = 'pending'`
   (`.agents/rules/database-design.md`). Scope `bots:read`.
   *Built 2026-10-26:* "may read", as the per-bot `GET /bots/:id/approvals`
   it mirrors (deciding still asks `update`), and the full
   `IDX_bot_approval_org_status ("organizationId", status, "createdAt", id)`,
   since the route takes any status (`pending` by default), at most 100.
   The per-bot route is paged since 2026-12-19: newest first, at most 50
   a page, a keyset cursor (`{ data, meta: { limit, nextCursor } }`); the
   console reads a bot's one pending card from it with `limit=1`.
   *Since 2026-12-19 pending approvals are read whole, without the 100: a
   bot has at most one (see "The Inbox reads past its caps").*
2. **A workspace event for approvals.** Approvals only stream on the
   per-bot SSE. Add `{ type: 'botApproval.changed'; id; botId }` to
   `WorkspaceEvent`, published when an approval is created or decided,
   and add its key to `useWorkspaceEvents`' map. Sessions and automation
   runs already stream (`session.changed`, `automationRun.changed`); pull
   requests stay polled, as the Pull requests queue is today.
3. **The marks**, a small `inbox` module: `GET /v1/inbox/marks` (the
   caller's marks, snoozed ones past `until` left out),
   `PUT /v1/inbox/marks/:itemKey` with `{ mark, until? }`, and
   `DELETE /v1/inbox/marks/:itemKey` for Bring back and Restore priority.
   Scope `inbox:write` for the writes, `inbox:read` for the read. An
   `inboxMark.changed` event to the person keeps two tabs in step.
   *Since 2026-12-19 the console looks marks up by key instead of reading
   this list, which stops at the newest 1000 (see "The Inbox reads past its
   caps").*

## 5. The console

*Superseded on 2026-10-29 for the rail, the list's place and the pane's
shape: see "As built: the Inbox in Plan" at the end.*

- **Rail.** `inbox` becomes the first id in `RAIL_ROUTES`
  (`apps/web/src/features/sessions/lib/rail-landing.ts`) with a bell icon
  and a count of open items, at `/inbox`. A person who never reordered
  the rail lands on it; a stored order gets it appended, see open
  question 1.
- **The list (left).** One row per item: icon by kind, a short line,
  where it comes from, how long it has waited, and its menu (§3). Filters
  by kind and by project, and *Show done*. A **Snoozed** section under
  the list, with when each comes back. The row in the pane is selected.
- **The pane (right).** The current item as one card, the frame's shape:
  who it is from, the question in a sentence, the facts (a pull request's
  checks and size, a run's failure line), and its answer buttons from §1.
  Answering adds a line to the pane's log above it ("Merged #121 into
  main", "Approved Ops · sessions_start") and brings the next item. With
  nothing left: "You're clear", with the count of sessions still running.
- **What each card says**, beyond its title and buttons:
  - *A bot approval*: the call it would run, its input under the tool in
    the chat's `ApprovalCommand`, one `key: value` line per field (strings
    as written, anything else as compact JSON), at most six fields and 200
    characters a value, cut with "…". The fields come in the order Postgres
    keeps `jsonb` keys (shortest first), not the order the bot wrote them.
  - *A failed session*: why it did not start, in the words its own page
    uses: the start log's code, translated, as the body, and the host's raw
    detail in a small line under it. While the log loads, or for a code the
    console does not know, the body is "Its host could not start it. Open
    it to see which step failed." The code-to-sentence mapping and the
    detail line are the platform kit's (`useStartFailure`,
    `StartFailureDetail` in `packages/frontend/web/src/i18n/`), and the
    copy for codes a person can act on is `errors.startFailure`.
  - *A failed run*: its first turn's exit code ("Exit 1", mono) beside the
    automation and its cause. A run of a deleted automation has nothing to
    open or run again, and its card says so. One predicate,
    `isAnswerableRun`, decides that for the card's words and its buttons.
    A bot's routine runs never reach the Inbox: the run list it reads is
    session automations' only, and a run names no bot.
  - *A pull request ready to merge*: its author ("by pau-g"), as a
    requested review's body already names.
- **The log** lives in the page's memory for this visit; the marks behind
  it are stored, the log lines are not.
- **Not in the first version:** the frame's message box to the
  Oppenheimer bot, its model and effort menus, suggestions, email items,
  and the general bot itself (the export's "Oppenheimer", which no note
  covers yet).

**Claude Code questions** are read from the agent's transcript, which
only exists in a browser attached to the session's terminal; nothing on
the server has the question or its options, and permission prompts are
not modelled at all. The first version therefore opens the session for
those. Showing the question and its options in the Inbox, and answering
from there, needs the runner to report a pending question to the API as a
session event: that is slice 4.

## 6. Slices

1. **API**: `GET /v1/bot-approvals?status=pending` with its index and
   tests; `botApproval.changed` on the workspace stream; the `inbox`
   module with `inbox_mark`, its three routes and its event; regenerate
   the API client.
2. **Console**: the `inbox` rail item and `/inbox` route, the list with
   kind and project filters and the pane with the four kinds and their
   answers, the count on the rail, light and dark screenshots.
3. **The row menu**: done, deprioritize, snooze, delete and the Snoozed
   list on top of slice 2.
4. **Questions in the Inbox**: the runner reports a pending Claude Code
   question (header, question, options) as a session event, the API keeps
   the latest open one on the session, and the Inbox answers it.
   Built, server and console (below).
5. **Later, not planned here**: the message box to a general bot, items
   that agents and sessions post themselves (*the first of these was built
   on 2026-11-02*: a line an agent sends with `runner sessions notify`,
   kept on its session and listed as a `notice` item, keyed
   `notice:<session>:<notice id>`; `../sessions/agent-tools.md` §2), email and customer chats
   (`../channels/channels.md`), batched delivery during a focus
   block (the research note §3).

## Decided (2026-10-26)

The owner asked for the feature to be built end to end without stopping
for these; they were settled with the defaults below and can be changed.

1. **Rail position.** Inbox goes first for everyone once: a stored rail
   order that lacks it gets it at the front, not the end, so it is where
   the console lands.
2. **Failed runs** show for 24 hours after the run, then drop out.
3. **A failed session** stays in, as `waiting-on-you` already counts it.
4. **Delete** is kept, as the frame draws it: it hides the occurrence
   with no log line, and clears a done item from *Show done*.
5. **A `release` flag `inbox`**, on by default, expiring 2026-12-31.
   *Removed 2026-12-26:* the Inbox is permanent, with no flag to switch it
   off.

## As built: the console (2026-10-26)

Slices 2 and 3 together: the rail item and `/inbox`, the list in the
console's sidebar, the pane, and the row menu with the Snoozed list.
Where it departs from the note above:

- **The keys' inputs.** No read reported what §3 keys by, so two small
  additions came with it: a session now answers `observedSince` and
  `stateSeq`, and every pull request row its `headSha` (only the briefing
  had it). A blocked session is `session:<id>:<observedSince>`; a failed
  or stuck launch, which records no moment its wait began, is
  `session:<id>:s<stateSeq>` (one failure is told from the next by the
  change count). Approvals, pull requests and runs are as §3 says.
- **An approval's project** is that of the session it started or the one
  its call names (`session_id`); a pending card has started none, so most
  are under No project until bots carry projects of their own.
- **Failed runs** are the workspace's automations' (`GET
  /automation-runs` lists session automations only); a bot's routine
  that fails is answered in its bot's chat. *Run again* also marks the
  failed run done: it stays failed for the day it shows.
- **Answering** an approval or a merge hides the item at once and logs it
  without storing a mark (its source drops it); *Open session* only opens.
- **The row menu's keys**: E and L act on the item in the pane and are
  painted on its row only; Delete has no key.
- **Show done** is on by default, as the frame draws it, and lists only
  what was marked done on this visit; the list's facets, Show done and
  the item in the pane are the address's search (`?type`, `?project`,
  `?hideDone`, `?item`). The log, Later and Show done are the page's
  memory, cleared on leaving the Inbox.
- **Snooze until tomorrow** brings it back at 09:00 the reader's time.
- **Off flag**: the rail drops the item and `/inbox` goes on to New
  session, which is where the console landed before. *Removed 2026-12-26*
  with the flag.
- **A blocked session never reached the Inbox** on a real runner: the
  runner announced a state only when it changed, and the control plane
  starts the 30 s clock only on a second report of the same state, so
  `waiting-on-you` from a question never fired, in the sidebar either.
  The runner now announces a blocked agent once more after 15 s
  (`../runner/runner.md` §9), and `e2e/tests/fleet/inbox-session.spec.ts` proves
  it end to end: a session on a real runner prints Claude Code's
  question, shows in the Inbox about 45 s later, and opens from its card.

## As built: the server for slice 4 (2026-10-27)

- **Two kinds of decision**, `SessionDecision` in
  `packages/shared/src/schemas/session-decision.schema.ts`: a `question`
  (an `AskUserQuestion` call, `id` its `tool_use_id`, up to four questions
  of up to six options, header and descriptions nullable) and a
  `permission` (Claude Code's dialog, `id` a hash of its text, a `title`,
  a nullable `detail` and two to nine options in screen order). Permission
  prompts were not modelled before; they are now, read off the screen.
- **The event.** The runner logs `agent.decision` `{ decision }` when what a
  blocked agent waits on appears, changes or clears (`../runner/runner.md` §9).
  The fold keeps it as `pendingDecision` (a `jsonb` column on
  `work_session`) and clears it on a null report, on any observed state
  but `blocked`, on stop, failure, close or restart, and on
  `decision.answered`. Sessions answer it as `decision`, null when
  nothing is pending.
- **The route.** `POST /v1/sessions/:id/decision` (`answerSessionDecision`
  in the client, `sessions:write`, `update Session`) with `{ id, answers:
  [{ picks, other }] }` for a question or `{ id, option }` for a
  permission. An `id` that is not the pending one is `SESSIONS_032`; an
  answer that does not fit (an index out of range, two picks or a pick and
  words for one choice) `SESSIONS_033`; a host with no link
  `SESSIONS_034`, and the decision stays pending.
- **The keys.** The answer is typed into window 0 as the keys a person
  would press, one `session.input` per key, 120 ms apart: `questionKeys`
  (moved to `@oppenheimer/shared/sessions`, so the chat view and the API
  share one encoding) for a question, the option's number for a
  permission. Then `decision.answered { id }` clears it at once; the
  runner's next report confirms.
- **Not certain:** the dialog parser was written against the dialog's
  shape in Claude Code 2.x (a rule or a box, the tool's name and command,
  the question, `❯ 1. Yes` …, a footer) and the fleet spec's printed
  question; a release that draws it differently reports no permission
  decision, and the Inbox then only opens the session, as before.

## As built: the console for slice 4 (2026-10-27)

- **The key.** A session waiting on a decision is
  `session:<id>:<decisionId>`, so a follow-up question is a new item and a
  mark on the last one never hides it; a session with none keeps the keys
  above.
- **The cards** (the frame's `qs` and `input` items). A permission: the
  dialog's question as the title, the session's name and checkout on the
  from line, what it asks about in mono, and one button per option in the
  dialog's order (the first the primary, the last a hairline), then Later
  and Open session. A question: every question numbered under its tag, its
  options as pills (one, or several), each description under its label,
  and an *Other…* field per question (words replace a single choice's
  pick, and a pick the words); *Send answers* waits until each has an
  answer. The parts are the design system's `InboxCardChoices`,
  `InboxQuestions`, `InboxQuestion`, `InboxQuestionOptions` and
  `InboxQuestionOption`; the command is the chat's `ApprovalCommand`.
- **Answering** (`useAnswerSessionDecision`) replaces the session's row in
  the lists with the one the API answers and logs "Answered <name>:
  <answer>". The agent stays blocked until its host sees the keys, so the
  plain wait the session falls back to is answered for the visit too, and
  no Open-session card flashes in between.
- **A refusal stays on the card**: stale (`SESSIONS_032`) reads the
  session again, and the pane keeps the card for the session (keyed by its
  id, not the occurrence), so the error stays over whatever it waits on
  now; host offline and an answer that does not fit say so in place.
- **Proven** by `e2e/tests/fleet/inbox-decisions.spec.ts` on a real
  runner: a Claude Code 2.x permission dialog printed in the shim's shell
  is answered with Yes, and the shell reads `1`; an `AskUserQuestion` of
  two questions (one choice, several with words of its own) is answered,
  and the shell reads exactly the 22 bytes `questionKeys` gives; once the
  call has a result the session leaves the Inbox.

## Stress test (2026-10-27)

The owner asked for "10 bots and 30 sessions with different kinds of
scenarios, and nothing breaks". `e2e/tests/fleet/inbox-stress.spec.ts`
(opt-in, `INBOX_STRESS=1`, the fleet on local hosts, about seven and a half
minutes)
is that run, repeatable:

- **One account, three real runners**, thirty sessions created at once
  across two projects and none: eight permission dialogs (Bash, an edit, a
  new file, a fetch, an MCP tool; two and three options; a boxed one; a
  "don't ask again" label wrapped over three lines), eight `AskUserQuestion`
  calls (one question to four, single and several choice, words of the
  reader's own, a non-ASCII answer), four blocked with nothing to read, five
  working, three idle (one stopped), two failed (a base branch that does not
  exist). Ten bots, six of them stopped on an approval, and both stub
  repositories watched, so three pull requests come in.
- Each waiting shell takes the terminal raw and records every byte it gets
  for twelve seconds after its answer, so a key typed twice, or into the
  wrong session, is in the file.
- **What it asserts:** the list holds exactly what the API says needs you,
  and the count beside Needs you, the bar's and the rail's agree with it
  (31 items); the card per kind; the project facet adds up. Every permission
  and question is answered from the Inbox (eight back to back, seven from
  two pages at once), and each session received exactly the bytes
  `questionKeys` gives, once. Two pages answering one dialog at the same
  moment: one 200, one `SESSIONS_032`, shown on the loser's card. A
  follow-up question on an answered session is a new item and is answered.
  The six approvals are approved or denied. Snooze, Deprioritize and Mark as
  done hold across a reload and a second page, and a new wait on the session
  marked done comes back.
- **Numbers.** A waiting session reaches the Inbox about 55 s after its
  screen is drawn (the runner's 15 s confirmation and the API's 30 s
  debounce). The full Inbox (31 items) is answerable 1.6–2.5 s after
  navigating to it (2.1–2.3 s with 7 items: the cost is the console's, not
  the items'), on 13 API requests: one per source (sessions, approvals,
  the two pull request scopes, failed runs, projects, marks) and the shell's
  own; no read per item. Over 60 s idle it makes none: the workspace stream
  is live and every poll stands down. Answering costs one request and two
  session-list refetches (the answer's event and the runner's report): 24
  requests for eight answers.

**What broke, and the fixes:**

1. **An edit or a new file never reached the Inbox.** Claude Code asks "Do
   you want to make this edit to app.ts?" and "Do you want to create
   app.ts?", which no phrase in the manifest's `question` rule names, and its
   numbered Yes / No pattern was anchored to the first line of the region,
   so it never saw the options. Those sessions read `unknown` and never
   waited on anyone. The option line is now read on every line
   (`apps/runner/.../manifests/claude.json`, 2026.10.27.1).
2. **Two answers at once both typed their keys.** The route checked the
   pending decision, typed, then recorded `decision.answered`, so two
   requests both passed the check: run against the old API, both pages got
   200 and the agent read the second answer as its reply to whatever came
   next. The answer now claims the decision first, appended only while the
   locked row still waits on it (`appendEventsIf`), and the loser is
   `SESSIONS_032` before a key is typed; keys that cannot reach the host put
   the decision back.
3. **The refusal vanished.** On the losing page the session's wait changed
   key, the address named nothing, and the pane jumped to the first item,
   unmounting the card that held the error. The pane now stays with the same
   session or pull request (`inboxSubject`) when the occurrence it named
   ended without this visit answering or marking it.
4. **The counts ran ahead of the list.** Answered items left the list from
   the page's memory, but the counts read the sources alone: after eight
   answers, 31 beside 23 rows until each runner reported. What was answered
   is now the product package's (`inboxAnswered`) and `composeInbox` leaves
   it out of the one view every count and the list are drawn from.
5. **A long option label was cut mid-word with no mark**: "Yes, and don't
   ask again for … commands in /home/runne". A clipped text of a decision
   now ends in an ellipsis, within the schema's bound.

The spec's own early failures were the spec's (the create throttle of 20 a
minute, the pull request queue still filling, a click that could never land
once the other page's answer reached it first, which is the product being
right; the race is now forced by holding both requests until both are
sent).

**One open flake.** In one of the final four runs, one session answered in
the back-to-back batch stayed listed past 20 s; the next three runs passed
whole and it was not reproduced. The spec now says what the row, the card
and the log held when it happens.

**Not covered:** failed automation runs (seeding one needs an automation,
its revision and a run written by hand; the Inbox reads them through the
same route as the Automations page), merging a pull request from the Inbox
(the stub's merges are shared by every spec that runs against it), Claude
Code itself (the shim prints what the real CLI draws; the dialog shapes are
2.x's), and a host going offline mid-answer (local hosts cannot lose their
network alone; the handler test covers the decision being put back).

## As built: the Inbox in Plan (2026-10-29)

The 2026-10-29 export (`Inbox.dc.html`, embedded by
`Tasks.dc.html?section=inbox`) moves the Inbox into Plan, and the owner asked
for it to look like a mail inbox. What changed from §5 and Decided 1:

- **Where it is.** Plan's first section, at `/plan/inbox`, first in Plan's
  sidebar with the count of what needs you. The rail has no Inbox item; its
  Plan item opens on the Inbox. `/inbox` redirects there, its search kept.
- **Where the console lands.** Still the Inbox: a reader who never dragged
  the rail, or whose stored order led with the former Inbox item, lands on
  `/plan/inbox`; one who dragged another item first lands there.
  *Changed 2026-11-09:* the owner asked that Plan open on whichever view is
  at the top of its own sidebar. The rail's Plan item, and the console's
  landing when Plan leads the rail, go to `/plan/open`, which redirects to
  the first view the sidebar shows (a hidden Inbox is skipped, as the
  sidebar skips it); the Inbox until the reader drags another above it.
- **The shape.** The pane is two columns, as a mail client: the list column
  (its head with the sidebar toggle, "Inbox", the unread count and the
  filter; a search, `?q=`, over sender, subject, body and source; a row per
  item with an unread dot, the sender and its age, the subject and a line of
  its body) beside the reading pane (a toolbar with Mark as done, Snooze
  until tomorrow, Deprioritize and Delete and "1 of 5"; under it the item as
  a message: the question as its heading, the sender on a round glyph with
  its projects and source and how long ago, the body, the facts and the
  answers). On a phone the list takes the width until an item is opened,
  and the toolbar leads with Back.
- **Who it is from.** A session's name, a bot's name, a pull request's
  author, an automation's name; a ready pull request's "by" fact is the
  sender now.
- **Unread.** An item is unread until it is shown in the reading pane, kept
  per occurrence on this device (local storage, the last 500 keys): a new
  wait on the same session comes back unread. Not stored on the server.
- **No greeting and no log.** The frame draws neither; what was done on this
  visit stays under Show done, struck through.
- **Nothing needs you** replaces "You're clear", with the sessions still
  running.
- **You're all caught up** (2026-11-14) replaces "Nothing needs you" as the
  clear pane's heading, centred under a small line drawing of an empty
  tray; the line under it and the list's own "Nothing needs you." stay.
- **Inbox zero** (2026-11-24) heads the list's own empty state: a check in
  a green disc, the title, and "Nothing needs you." under it, in place of
  the one muted row. Filters or words that match nothing show "No matches"
  over a search-x disc. The owner asked for it; it is the icon tier in a
  column the design system would otherwise give an inline row.

## Reports: a problem with its pictures, answered here (2026-11-09)

The owner asked on 2026-11-09 for the agents that work unattended to send
him the problems they find, with images, and to answer them only in the
Inbox (`../../research/unsupervised-work.md` is where the ask came from).
Until now the one thing an agent could post was a line of text
(`runner sessions notify`, §6 slice 5), from a session on a paired host,
with nothing to answer. A routine in a vendor's cloud has no host and no
runner, and a picture had nowhere to go. What changed from the first
version's "nothing stored but the marks":

- **A report is stored.** `inbox_report`: a title, a body, who sent it in
  its own words (`source`), a link to where the problem can be seen, and up
  to four pictures (PNG, JPEG, GIF or WebP, 5 MB each, judged by their
  bytes), kept in the deployment's storage. It is the only Inbox item with
  a table, because no other source knows it.
- **Anything with a token can send one.** `POST /v1/inbox/reports`, as
  `multipart/form-data`, under a scope of its own, `inbox-reports:write`.
  Reading them, their pictures and the answer is `inbox-reports:read`.
- **The answer is given in the Inbox.** The card shows the pictures and a
  box; `POST /v1/inbox/reports/:id/answer` takes the text under
  `inbox:write`, the scope of the owner's own Inbox. A token that holds
  only the two report scopes can send and read, and cannot answer what it
  asked.
- **The agent reads the answer by asking.** `GET /v1/inbox/reports/:id`
  carries `status` and `answer`. Nothing is typed into a terminal and
  nothing wakes the sender: a routine that runs once a day reads its open
  reports at the start of its next run.
- **In the list** a report is one more kind, keyed `report:<id>`, with the
  marks every item has. An answered report has left the Inbox.
- **The console hears of it** on the workspace stream
  (`inboxReport.changed`), so a report sent while the Inbox is open appears
  without a reload.

Decided with the defaults below; each can be changed.

1. **No notification outside the console yet.** The report is the
   notification: it raises the Inbox's count. A browser notification and
   phone push stay where `../sessions/agent-tools.md` §2 leaves them.
2. **One answer, free text.** No options to pick from, and no thread: a
   follow-up is a new report.
3. **Reports are the workspace's**, not one person's: with one member a
   workspace (`../foundations/auth.md`) that is the owner.
4. **A report is kept** after it is answered, with its pictures. Nothing
   sweeps them yet.

## Pull requests are opt-in (2026-11-10)

The agents open their pull requests under the owner's GitHub account, so
every one of them with nothing holding it sat in the Inbox as "Merge #…",
the owner's to merge, and buried what actually needed them. The owner
asked for an Inbox that holds only what is stuck or waiting on an answer
and what a bot or an agent sent: waiting and failed sessions, bots'
approvals, reports, sessions' and bots' notices, and failed automation
runs.

- Both pull request items (a review asked of you, yours ready to merge) are
  off by default. **Show pull requests**, in the list's filter menu beside
  Show done, brings them back; Type offers Pull requests only while it is
  on.
- The choice is the reader's, kept on this device
  (`oppenheimer.inbox.pulls`), like the sidebar's pins: a view preference,
  not an account setting.
- Off, the Inbox does not read the two pull request queues at all, so it
  spends no GitHub calls on items it would not list. Every count (the
  list's and Plan's sidebar) follows the switch at once.
- Pull requests stay where they always were: the Pull requests page.

## Bulk actions (2026-11-11)

The owner asked to act on several items at once rather than one row's menu
at a time.

- **Selecting.** An open row has a checkbox in the unread dot's place, shown
  on hover or focus, and on every row once one is checked. Shift-click picks
  the run since the last row picked. Where there is no hover (a phone), the
  row menu's **Select** checks that row. A done row (Show done) is not
  selectable. The selection is the list's, for this visit: a row that leaves
  the list (marked in another tab, filtered out) leaves it too, and Escape or
  the bar's cross clears it.
- **The bar.** While anything is selected, the list's head gives way to a
  selection bar: select all (mixed while only some are), "N selected", and
  the row menu's actions for all of them: Mark as done, Deprioritize (Restore
  priority when every selected row is already low), Snooze 1 hour or until
  tomorrow, and Delete. Each clears the selection.
- **One request.** A bulk action writes the cached marks once, so every
  row leaves on the click, then sends the whole selection to
  `POST /v1/inbox/marks/batch` (`itemKeys`, at most 500, and a `mark`, or
  `null` to clear each one's). The API checks every key and the snooze's
  end before it writes any, writes every mark in one transaction, each
  with its own event as a single put or delete would, and answers the
  marks in force (since 2026-12-19, the selection's marks only). A first cut
  sent one request per row; the review found that "select all" on a large
  Inbox (up to a hundred failed runs alone) ran past the default hundred
  requests a minute and left the selection half marked.
- On a phone a hidden checkbox takes no tap: a tap on a row opens it.
- E and L still act on the item in the pane, not on the selection.

## Tasks an agent made (2026-11-12)

The owner asked that a task an agent creates not start on its own or slip
quietly onto the board: it waits in the Inbox for him to triage. Until now
only Plan's log knew who made a task (`plan_event`'s actor), and only a
bot's writes were logged as an agent's.

- **The task says who made it.** `task.origin` is `person` or `agent`, and
  `task.triagedAt` is when its person took it up: null while an agent's task
  waits. A task the person makes is taken up when it is made, which the
  database holds (`CHK_task_triage`); every task from before is the person's.
- **Who is an agent.** A bot's plan tools, and any request on an API token or
  an OAuth grant: the MCP server, the CLI and scripts reach the API that way.
  Only a browser session is the person. So a task the owner adds with
  `opp tasks add` lands in the Inbox too: the API cannot tell his hand from
  an agent's on the same token, and the Inbox is the safe side.
- **Taking it up**, by the person (a browser session) only: giving it a TODO
  day, starting or linking a session on it, or dismissing it
  (`POST /v1/tasks/:id/triage`, `triageTask`, `tasks:write`, `update Task`).
  An agent doing any of these leaves it waiting. Taken up once, it stays so;
  nothing is logged for it, as nothing is for a TODO day.
- **In the Inbox** a waiting task is one more kind, keyed `task:<id>` (it
  waits once), from the board's own read of the tasks, so nothing new is
  fetched. Its card: the title, the notes, its column and due date, and
  **Put on today** (the primary: today as its TODO day), **Start session**
  (Start session on the board), **Dismiss** and **Open task**. Type offers
  **Tasks**. **Delete** on it also dismisses it, since no mark brings a
  deleted item back; **Mark as done**, snooze and deprioritize are marks
  only, as for every item (a mark is the person's, on every device), so a
  task marked done stays under Show done for the visit like any other item
  (which, like them, offers no Bring back). A done task no longer waits.
- **Not changed:** the task is on the board from the start, in the column
  the agent chose, and an agent's TODO day still puts it on TODO; nothing
  starts on its own, as before (only a session started or linked by someone
  moves a task, `../plan/plan-product.md` §4). The Inbox is where the person
  learns of it.

Decided by the agent that built it, for the owner to accept or change:

1. Every token or OAuth call counts as an agent's, the CLI included.
2. Delete dismisses the task as well as hiding the item; Mark as done is a
   mark only, as for any item, so the task is not taken up by it.
3. The board and TODO show an agent's task as they always did; it is not
   held back from them until it is taken up.
4. The name for the state is "waiting in the Inbox"; "Unassigned" stays the
   project for tasks with no project.

## A question reaches you in seconds (2026-11-23)

The owner asked that every time an agent needs them, a question or a
permission, they are told. Measured before the change, a blocked session
reached the Inbox about 55 s after its screen was drawn (the stress test's
number above): the runner looks every 10 s, confirms a block 15 s later,
and the control plane then waited 30 s more. Nothing announced the
session when that wait ran out, so it showed only at the console's next
refetch. And for two of the three agents a session can be given the
runner's tools, it never showed at all:

- **Codex** was never seen blocked. Its manifest was written from the
  published behaviour; watched against Codex 0.171 in tmux, its approval
  (`Would you like to run the following command?`) matched none of its
  phrases, and its Plan-mode question also says `esc to interrupt`, so it
  read as working.
- **OpenCode** had no rule that said blocked. Its `Permission required`
  dialog read as unknown.

What changed:

- **The manifests come from the real screens.** Codex's rules read the
  `Action Required` it writes into the terminal title while it waits, and
  the approval's and question's own words; OpenCode's read its
  permission dialog and its footer. The captured screens are
  `testdata/screens/` in each agent's folder under
  `apps/runner/internal/sessions/adapters/agents/`, and
  every one is classified in a test.
- **The control plane adds no wait.** A block confirmed by a second report
  is `waiting-on-you` at once (`session-group.policy.ts`). The debounce's
  rule stands: one report claims nothing, and a duration is measured only
  from a recorded transition.
- **The runner confirms in 3 s.** The session loop looks again 3 s after it
  sees an agent block, instead of a whole 10 s tick on and a 15 s
  confirmation (`../runner/runner.md` §9).
- **The flip is an event.** Because the group now changes on the second
  report, a write, `session.changed` reaches the console when it happens;
  before, crossing 30 s changed nothing anyone was told about.

So a question shows 3–13 s after it is drawn: up to 10 s for the loop to
see it, 3 s to confirm (the runner's sessions service keeps that clock, from
when it saw the block, and tells its loop when to look). Measured on a real
runner with the console in a second tab, never reloaded: 6–13 s. Since
2026-12-27 an agent that reports what it does shows it in about 5 s: its
report brings the look forward (`../runner/runner.md` §9). The others are as
above.

Not yet: a browser notification and the Chrome extension telling you
about a runner session come next, as their own changes; a phone push
is the backend's, later. OpenCode's `question` tool and Codex's
older-release prompts were not watched.

## A notification in this browser (2026-11-24)

The second step of the owner's ask: the Inbox is where a wait lands, but
only for a reader looking at it. Now a console tab the reader is not
looking at raises a system notification for each session that comes to
wait on them and each notice an agent sends; a click brings the tab
forward on that session.

- **Opt in, per browser.** "Notify me in this browser" in the Inbox's
  filter menu, beside Show pull requests, kept on the device like it.
  Turning it on is what asks the browser for permission (a browser asks
  only on a click); a permission refused or revoked shows the item as
  blocked rather than on.
- **The Inbox's own items, from the session list alone.** A waiting
  session and a session's notice, keyed as the Inbox keys them, so one
  occurrence is told once and a new wait on the same session is told
  again. What already waited when the console opened is remembered, not
  announced.
- **Only where the reader is not looking.** A hidden tab, or a window
  without focus; the tab in front stays quiet. Every open console tab
  hears the change through the workspace stream, so the reader's other
  tabs are the ones that tell.

Not yet: bot approvals, pull requests and failed runs are not told this
way (they are not on the session list); the Chrome extension telling about
runner sessions is next, and a phone push is the backend's, later.

## A finished turn, a long wait, and a mute (2026-11-24)

The owner asked on 2026-11-24 for the console to notify also when a
session's dot goes blue, again once a session has been left for thirty
minutes, and for a way to turn a session's notifications off from its row,
the way Mark as unread is set. On top of "A notification in this browser":

- **A turn that ends is told.** A session that moves into
  `ready-for-review` (its row's blue dot) raises one notification, "<name>
  finished its turn". Each move is one notification; a session already blue
  when the console opened is not announced. The reader's own Mark as unread
  is blue too but is theirs, so it is never told.
- **A long wait is told once more.** A session still amber or blue thirty
  minutes after it got there (by the host's `observedSince` when it moves
  while the tab looks, else when the tab saw it; a session already waiting
  when the console opens is reminded thirty minutes after that) raises one
  reminder, "<name> has waited 30 minutes".
  Once per stay: a session that moves on and comes back starts a new clock.
  An idle or working session is never "stale". The console looks once a
  minute, so the reminder lands within a minute of the thirty.
- **Mute, per session, per browser.** Mute notifications in a row's menu,
  beside Mark as unread, kept on the device like it (and followed by the
  browser's other tabs); a muted row shows a crossed-out bell where it has
  no dot. A muted session raises none of the four notifications (a wait, a
  notice, a finished turn, a long wait); the Inbox and the sidebar still
  show it.

Still from the console only: with no console tab open, nothing is told.

## A session left unattended is an Inbox item (2026-11-27)

The owner asked on 2026-11-27 for the thirty-minute reminder to stop being
a browser notification and to be an element of the Inbox instead, telling
that the session needs to be moved forward, with a setting in the sidebar to
turn it off. This replaces "A long wait is told once more" above:

- **No notification for a long wait.** The console's notifications tell a
  session that comes to wait on you, an agent's notice and a finished turn,
  nothing more; the thirty-minute reminder is gone from them.
- **An `unattended` item.** A session whose turn ended (its row's blue dot,
  `ready-for-review`) and that nobody has opened for thirty minutes, counted
  from the host's `observedSince`, is listed in the Inbox: "<name> is waiting
  to move forward", with Open session. Opening the session reads its turn
  and takes the item away; Done puts it away for that turn.
- **Reply here.** The owner asked the same day to answer it on the card,
  as a bot's notice is: Reply here opens the session on the card, streamed
  as its own page draws it (its chat and its terminal, typed into over the
  terminal as there), without marking its turn read, so opening it does not
  take the card away. Once the session goes back to work it leaves the list.
  A first try with a bare text box sent through `POST /sessions/{id}/prompt`
  was not what the owner meant ("it is not the session streamed"); it never
  shipped.
- **Per session, Mute.** The owner asked the same day to turn it off for
  one session: a row's Mute notifications (kept on the device, as before)
  now also keeps that session out of the unattended items, while the
  sidebar's switch turns them off for all.
- **Follow-up.** The thirty minutes count from `observedSince`, else the
  log's last event: a rename or a move of a session left unread restarts
  them, so the item comes later than it should, never earlier. A stored
  turn-end time on the session would make the count exact. It is keyed by
  the session and its unread turn (`unattended:<id>:turn:<seq>`, the
  session's `unreadReport`, which only a new turn changes), so a rename or a
  move does not bring a turn marked Done back, and so the next
  turn left unread comes back however the last one was marked. It counts
  under Sessions in the Type facet and in the rail's count.
- **Amber is already there.** A session waiting on you (amber) is an Inbox
  item from the moment it waits, so it gets no second one; idle and working
  sessions never do.
- **A switch in the sidebar.** "Remind me after 30 minutes unread", the
  sessions sidebar filter menu's last check, is on by default and kept on
  the device like the Inbox's other switches (followed by the browser's other
  tabs). Off, no such item is listed or counted.
- The Inbox is composed in the console, so the item is the console's: the
  Chrome extension and the phone do not list it.

### The timer starts when the session goes idle (2026-11-28)

The owner asked on 2026-11-28 for a reminder for every session, timed from
the moment its turn ends, whether or not it was opened: "once a session goes
idle the timer starts". Reading a turn used to stop it, and turns are read
within seconds while a session is on screen, so on that day one turn in
about forty reached the Inbox. What changed from the items above:

- **An `unattended` item** is a live session at its prompt (idle or blue,
  not working, not waiting on you, not stopped, not being deleted) whose last turn ended
  thirty minutes ago or more. Reading it does not take it away. It leaves
  when the session goes back to work (its next turn is a new occurrence), or
  when it is marked Done or snoozed. Open session opens it and leaves it
  listed.
- **Timed from a stored turn end.** The session row keeps when its last
  turn ended (`reportAt`, beside `reportHash`), backfilled from the log, and
  the API serves it as `lastReport { hash, at }`. The count no longer moves
  with a rename or a read, closing the follow-up above.
- **Closed sessions are not in it.** A session that closed, such as an
  automation's run, is left out: the console does not read closed sessions,
  and one cannot be answered. Whether its unread result should be an item
  is an open question.
- **The switch** reads "Remind me 30 minutes after a session goes idle".
  Since 2026-11-29 it reads "Idle reminder", with "30 min" as its value: the
  long label had widened the filter menu from 230px to 360px.

The same day the owner found the row menu long with Mute in it and asked
for a sublevel: Mark as unread and Mute notifications moved into a
**Notifications & read** pane, opened from the menu the way Move to project
is. The first level keeps Pin, Rename, Move to project, Share, Select, Hide
and Delete.

### Owned by the backend, for every live session (2026-12-03)

Sessions whose agent manifest could not classify both `working` and `idle`
(eight of the thirteen agents, including Antigravity and Blank terminal),
adopted Claude Code cloud sessions, and turns that flickered through
`unknown` never recorded a `reportAt` and therefore never reached the Inbox.
Moved the entire 30-minute idle reminder to the backend:

- **Folded activity columns (`lastActivityAt`, `lastActivitySeq`)** on
  `work_session` (backfilled from `work_session_event`), updated on start,
  restart, prompts, decision answers, entering or leaving active work
  (including `working -> unknown`), and a new throttled `session.interacted`
  event from terminal typing (relay and direct WebRTC) and cloud chat
  activity. Reading (`report.acknowledged`), renaming, moving, hiding and
  idle-to-`unknown` flickers never move it.
- **One backend policy (`sessionUnattended`)** served directly on every
  session as `unattended { key, since } | null` alongside `lastActivityAt`.
  Every open live session (not stopped, not closing, not working, not
  blocked) quiet for 30 minutes is included, and existing `turn:<seq>` keys
  are preserved when the last activity was a finished turn.
- **Durable 30-minute checks (`session-idle-checks` queue)** staged on the
  outbox whenever a live session enters or advances a quiet period; when the
  job fires and confirms the epoch still matches, it raises
  `SessionUnattendedDomainEvent` so `workspace-events` pushes `session.changed`
  immediately to connected consoles (and gives future notification channels
  one backend hook).
- **Thin client.** `composeInbox` reads `session.unattended` directly with
  no client-side timer heuristics; the device switch (`Idle reminder`) and
  per-session Mute stay as before.

### Ten minutes by default, set by the deployment (2026-12-03)

The owner asked on 2026-12-03 for the unattended reminder to come after ten
minutes of quiet instead of thirty, and then for the number to be a setting.
This changes every "30 minutes" in "Owned by the backend, for every live
session" above, and nothing else:

- **A setting, ten by default.** `SESSION_UNATTENDED_AFTER_MINUTES` (whole
  minutes, 1 to 1440; `sessions.unattendedAfterMinutes`) replaces the shared
  constant. It is read once, into the sessions module's
  `SESSION_UNATTENDED_AFTER_MINUTES` value, and handed to the backend policy,
  which decides `unattended` and when each `session-idle-checks` job is due.
  The aggregate no longer computes the due time: it raises the quiet period's
  start (`quietSince`), and the handler that stages the job adds the setting.
- **The console says the number in use.** `GET /health/capabilities` serves
  `session_unattended_after_minutes` for the sessions sidebar's switch
  ("Idle reminder · 10 min"), and each session's `unattended` carries the
  `afterMinutes` it crossed for its card ("over 10 minutes").
- **Changing it is safe both ways.** A check staged under a lower setting
  that runs before the current one is due is rescheduled for the current due
  time (a gap over a minute is no longer read as clock skew); one staged
  under a higher setting lists the session late, at its old time.
- **Across the deploy.** The scheduling event carries `quietSince` and, for
  one release, `dueAt` (`quietSince` plus the old thirty minutes): a row
  staged by the old code is scheduled at its `dueAt`, and an old replica
  reading a new row stages its check at thirty minutes, the time its own
  handler expects, so neither drops the push (at worst it comes late, never
  later than before).

### One click to mute, from the row and from the card (2026-12-04)

The owner found the Notifications & read pane a second click for every
mark, and asked for the marks on the first level and for a way to mute a
session from its Inbox card:

- **The row menu is flat again.** Mark as unread (or read) and Mute (or
  Unmute) notifications sit on the first level of a session row's menu,
  after Share, and on the selection's right-click menu after Move. The
  Notifications & read pane is gone; Move to project keeps its pane.
- **Mute session on the idle card.** The unattended card has a third
  answer, Mute session, beside Reply here and Open session. It mutes the
  session the same way the row's menu does (`PUT /v1/sessions/{id}/mute`),
  so the card leaves the list at the click; a toast says where it went
  ("The Inbox no longer lists it when it sits idle") with an Undo that
  unmutes it. A mute the API refuses puts the card back and says nothing.
  The other session cards (waiting on you, failed) do not offer it: a mute
  only keeps a session out of the idle reminder.
- **Checks already queued at thirty minutes are harmless.** Each check
  recomputes from the policy when it runs: one whose activity epoch moved on
  (the session's next quiet period has its own check at ten minutes) is
  dropped, and one still quiet raises `SessionUnattendedDomainEvent`, late.
- **A session already quiet ten minutes when this deploys** is unattended on
  the next read of the sessions list, so the Inbox lists it then; nothing
  pushes for it at the ten-minute mark, since its only check was queued for
  thirty, and that check pushes `session.changed` when it runs.
- The 2026-12-03 backfill migration that staged the first checks keeps its
  `'30 minutes'`: it has run, and is not edited.

## No browser notifications (2026-12-03)

The owner asked on 2026-12-03 to remove the browser notifications
everywhere. This replaces "A notification in this browser" and "A turn that
ends is told" above, and the Chrome extension's notifications:

- **The console raises none.** "Notify me in this browser" is gone from the
  Inbox's filter menu, and nothing in the console calls the browser's
  Notification API: a wait, an agent's notice and a finished turn are shown
  by the Inbox and the sidebar only. The switch's stored value
  (`oppenheimer.inbox.alerts`) is no longer read.
- **The extension raises none.** It no longer asks for Chrome's
  `notifications` permission; the badge and the popup are how it tells you
  about cloud sessions and, connected, about the sessions on your hosts. The
  console URL it asked for only told a notification's click where to open,
  so it is gone too.
- **Mute stays.** A row's Mute notifications still keeps that session out
  of the unattended items; its name is unchanged for now.

## Every open session moves or is closed (2026-12-03)

On 2026-12-03 only 3 of 13 open sessions on dev were reminded. A session
blocked for 8 hours, whose "waiting on you" item had been marked Done, was
told about nowhere; stopped sessions still open, quiet from 9 hours to 40
days, were never reminded. The owner's words: "All the sessions. The idea is
that all the sessions are moving or should be deleted. There is an
exception: the time that I stop a session's notifications. In that case I
want that that session stays there. This way I can work more." And: "This
has to go into the backend." This replaces who is eligible in "The timer
starts when the session goes idle" and "Owned by the backend, for every live
session" above ("not waiting on you, not stopped", "not stopped, not
closing, not working, not blocked"), and "Mute, per session, per browser":

- **Every open session, whatever its state.** An `unattended` item is any
  session still open in the workspace that has been quiet past the
  threshold: idle, at its prompt with an unread turn, `unknown`, blocked on
  the person, stopped, failed, a launch that never became ready. Only three
  are left out: a session whose agent is working (it is moving), one being
  closed, and one already closed. A stopped or failed session's last
  observation of `working` no longer counts: its process has ended.
- **When the quiet starts.** The fold starts the clock on the session's
  request (so a launch that never became ready is timed from it), on a
  retried start, on its first failure, on its first stop, and on entering
  `blocked` (as it already did): a blocked session is timed from when it
  became blocked, a stopped one from when it stopped. A stop or a failure
  reported again moves nothing, so a Done mark holds. The rest is as before.
  Each of these starts a quiet period, and so stages its idle check.
- **The wait and the reminder are separate items.** Done on a session's
  "waiting on you" item puts that item away and nothing else: once quiet
  past the threshold, the session is also an `unattended` item, with its own
  key. Done on the `unattended` item puts it away until the next activity,
  as before. The keys are unchanged (`unattended:<id>:turn:<seq>` or
  `unattended:<id>:act:<seq>`), so marks already set still match.
- **Across the deploy.** A migration brings the stored clocks of open
  sessions up to what the fold now folds (the latest request, retry, first
  failure or first stop, when it is later than the activity recorded), and
  stages a check for each newly eligible session not yet past ten minutes.
  One already past it needs none: `unattended` is computed on every read.
- **Mute is the API's, per person.** A row's Mute notifications (and the
  selection bar's) writes `PUT /v1/sessions/{id}/mute` (`sessions:write`),
  kept in `session_mute` per person and session; every session answers
  `muted` for its reader. A muted session is never `unattended` for that
  person (the API answers null), so every browser the person signs in
  with agrees, and any other client that reads sessions gets the same
  answer (none draws the reminder yet), and it stays in the sidebar
  as it is, with its crossed-out bell. A change pushes `session.changed` so
  open consoles follow it. There are no browser notifications left for it
  to silence ("No browser notifications").
- **No mute is lost.** The console, on its first load in a workspace,
  hands the ids still in this browser's `oppenheimer.sessions.muted` to the
  API once and removes the key; an id whose session is gone is dropped, one
  the API could not take for now is kept for the next load.

## Its own page, and a deck (2026-11-24)

The owner asked on 2026-11-24 for the Inbox to leave Plan and have a page of
its own, as one of the platform's core features, keeping the mail look but
as easy as a swipe to answer a question and move on to the next item. What
changed from "As built: the Inbox in Plan":

- **Where it is.** `/inbox`, the rail's first item again, with the tray
  glyph, a dot while anything needs you and the count beside its name (the
  rail reads the Inbox on every page now, where Plan's sidebar read it only
  on Plan). `/plan/inbox` redirects there with its search. Plan's sidebar
  drops it, and Plan opens on the view at its top: the board for a reader
  who never dragged one. Off flag, the rail drops the item and `/inbox` goes
  on to New session (*until 2026-12-26*, when the flag was removed).
- **Where the console lands.** The rail's first item: the Inbox, put at the
  front once for a reader whose stored rail order predates it (as Decided 1
  had it); one who then drags another item first lands there.
- **No sidebar.** The page stands beside the rail with nothing between: its
  list column and the deck are the whole window (a route says so with
  `sidebar: 'none'`, which the shell reads). A first cut drew the kinds and
  projects there as folders; the owner asked for it gone the same day. Type
  and Project stay in the list's filter menu.
  *Changed 2026-12-17:* the owner asked for the Inbox to be laid out like the
  other pages ("sidebar should be like the others"; "the inbox middle sidebar
  should not have a custom width"). From 768px its list column is the
  console's sidebar: the sidebar's width, surface and border, the brand row
  over it, the account row at its foot and the page bar's sidebar toggle,
  with the list's head, search and rows inside; the deck takes the pane. On
  a phone nothing changes: the list is the page, its head the top edge with
  the menu toggle (the route's `bar: 'own-on-phone'`, so the shell draws no
  bar there), and it gives way to the deck when an item is opened.
  *Changed 2026-12-19:* the owner found the Inbox's heads the ugliest of
  any page. From 768px the list is headed as every sidebar list is (the
  small muted "Inbox" over the search, the unread count beside it and
  Select, Refresh and the filter as quiet glyphs, as Sessions' head has
  them), with no rules across the sidebar, and its rows are inset and
  rounded as the sidebar's rows are. The deck's toolbar under the page bar
  is gone: its place ("1 of 5") and the progress hairline sit in the page
  bar, beside the sidebar toggle, so the pane has one bar like every page
  (the route's `bar: 'own'`). On a phone the list's head and the deck's
  toolbar stay as they were; `own-on-phone` is gone from the shell.
- **The reading pane is a deck.** The item in hand is a card, with up to two
  cards peeking under it for what is left. Its answers (a session's choices,
  else the answer row's right side: Approve, Merge, Send answers) wear the
  digit that presses them where there is a keyboard, and 1–9 press them; the
  leading controls (Later, Open session) are never numbered. E marks it done
  and the card goes off to the right, S snoozes it until tomorrow (up), L
  deprioritizes it, J / → and K / ← go through the stack without acting. On
  touch the card follows a sideways drag, stamped Done or Later, and past
  96px it is put away: right is done, left is Later. A drag that starts on a
  control, or goes more up than across, scrolls. With reduced motion nothing
  slides.
- **Next is the next.** Once a card is answered or put away the deck goes on
  to the item that followed it, not back to the top, so working down from
  the middle keeps one's place.
- **Progress.** A hairline of primary along the page bar's bottom edge (the
  toolbar's on a phone) fills
  as the visit is cleared (done, answered, snoozed or deleted, each item
  once), and the clear deck says how many were cleared on this visit.

Decided by the agent that built it, for the owner to accept or change:

1. A swipe never answers a question or approves a call: right is Mark as
   done, left is Later. Answers stay a press (a button or its digit), so a
   stray swipe cannot approve a command.
2. The rail's dot is the Inbox's count, not its unread count: anything that
   needs you lights it.
3. The account menu, which lives in the sidebar's foot, is reached from any
   other page; the Inbox has no sidebar to hold it.
   *Changed 2026-12-17:* the Inbox's list is the console's sidebar from
   768px, so the account menu is at its foot there too.

### The card's actions, reshaped (2026-11-24)

Shown the first deck, the owner found the answer row busy (Later, Open task,
Start session, Dismiss, Put on today) and asked, mock-up by mock-up, for
fewer choices and one place for the moves every card shares. Built the same
day:

- **The bar over the deck** keeps only "3 of 12" and the progress line. Its
  Done, Snooze, Deprioritize and Delete buttons are gone; the row menu in the
  list keeps them all.
- **The card shows only its answers**, as full-width rows, the main one
  first and numbered from 1 (two side by side, more one under the other).
  Later is gone everywhere; Done buttons on the cards are gone (the dock has
  it); a task loses Dismiss, which Done now does, and Open task, since Start
  session is there.
- **The dock under the card**: Previous, Done and Next, each with its key
  (K, E, J). Next moves on without acting, so the item stays.
- **No Done while something waits on an answer**: a session whose agent is
  blocked (`lifecycle` open), and a bot's approval. Done would hide the card
  and leave the agent stuck; such a card leaves only when answered, and Open
  session is its last answer, to answer in the terminal. *Superseded on
  2026-11-28: every card has Done (below, "Done on every card").*
- **A swipe**: right is Done (only where Done is offered), left is Next.

### Done on every card (2026-11-28)

The owner found a waiting session with only Open session, Previous and Next,
and asked for Done on every card. The rule above is reversed:

- **Every card has Done** on the dock, with E and a swipe right, as the row
  menu and the bulk bar already offered Mark as done for every item.
- **Done is the occurrence's mark and nothing else**: the same `done` mark as
  any item. It never answers, approves, denies, cancels or stops what the
  card is about; the session, the question and the approval are where they
  were, answered on the session's page or in the bot's chat. The one write
  beyond the mark stays as it was: Done on a task an agent made also takes
  it up (2026-11-24), so it stays on the board as it is and does not wait
  again.
- **A card whose answer is still owed says so** (`waitsOnAnswer`: a blocked
  session, a pending approval): a line over the dock, "Done hides this card
  only. The agent keeps waiting on your answer", which Done names as its
  description, and a notice after Done from any entry point (the deck, a
  row, the bulk bar). No confirmation dialog: the press stays one key, and
  the card is under Show done for the visit.
- **The next wait comes back**: a session's next decision or block, and a
  bot's next approval, are new occurrence keys, so a new item.
- **A questionnaire goes one question at a time**: the bars and "Question 2
  of 3" over it, Back; one pick of a single choice moves on by itself,
  several picks or words of one's own move on with Next question; then the
  answers in a list, each a way back to its question, and Send answers.
- **Mark as done takes up a task an agent made** (it used to be a mark
  only), as Dismiss did, so a task marked done does not come back.
- The numbers on the answers are written by the deck on each one
  (`data-answer-key`): a CSS counter was not recounted when the
  questionnaire moved to its next question.

This replaces, in "Its own page, and a deck" above: E, S and L (S and L are
gone), the swipe left as Later, the keys line under the deck, and Decided 1
(a swipe still never answers; right is Done, left is Next).

## The Chrome extension tells about your hosts too (2026-11-24)

The third step of the owner's ask. The extension already told about Claude
Code cloud sessions; connected to Oppenheimer, it now also tells about the
sessions on the person's own hosts, so a wait reaches them with no console
tab open at all.

- **The same connection.** After its report it reads the workspace's open
  sessions with the token the person gave it (`sessions:write`, which
  includes reading). Nothing new leaves the machine.
- **The Inbox's occurrences.** A session waiting on you (a question, a
  permission, a failure) and an agent's notice, keyed as the Inbox keys
  them, each told once with a Chrome notification; the first read after
  connecting only remembers. The badge adds the waiting sessions to the
  cloud ones. A cloud run Oppenheimer launched is left to the claude.ai
  tracking, so it is told once.
- **A click opens the console** on that session, at the URL the person
  gave in the popup or one worked out from the API's.
- **Every minute**, the extension's own poll; the console's browser
  notification is the one that tells within seconds.

Not yet: the popup does not list the runner sessions, only counts and
tells them.

### Selecting, found at a glance (2026-11-24)

The owner looked for bulk actions and did not find them: a row's checkbox
showed only on hover. **Select** in the list's head now opens the selection
bar with every row's checkbox shown and its actions waiting until a row is
checked; **X** checks or unchecks the item on the deck, as in a mail
client; Escape or the cross leaves selecting. Hover, Shift-click and the
row menu's Select are unchanged ("Bulk actions").

### Done leaves the list (2026-11-24)

"As built: the console" (2026-10-26) had Show done on by default, so what
was marked done stayed in the list for the visit, struck through. The
owner asked that a done item leave the list: Show done is off unless the
filter menu turns it on (`?done`, replacing `?hideDone`), and then lists
what was marked done on this visit, as before.

## The Inbox reads past its caps (2026-12-19)

The Inbox read each source up to a cap and said nothing about what lay past
it, so an item could vanish or come back for no reason a reader could see.
Each read now reaches everything it needs:

- **Marks are looked up by key.** `GET /v1/inbox/marks` returned the newest
  1000, so an item marked done long ago came back once 1000 newer marks
  existed. The console now asks `POST /v1/inbox/marks/lookup` for the marks
  on the items it is about to show (`itemKeys`, at most 200 a request, the
  console splitting the list), `inbox:read`, on the
  `UQ_inbox_mark_item` index. A snooze whose end has passed is still left
  out. An item is held back until its mark is known, so a new item never
  shows for a moment before its done mark arrives. A mark on an item that
  no longer exists costs nothing: nothing asks for it. The GET stays, as
  "your latest marks", for the e2e specs that read it; the console no
  longer does. The batch write answers the marks on its selection, not
  the latest 1000.
- **Open reports are paged.** `GET /v1/inbox/reports` takes `limit` (at
  most 100) and `cursor`, and answers `{ data, meta: { limit, nextCursor } }`,
  newest first on a keyset of `(createdAt, id)`, so a report answered or
  sent between two pages is neither skipped nor read twice. A cursor is
  for the status it was made for. The console walks every page, up to
  50; when a later page fails it keeps what it read and says that some
  reports could not be loaded.
- **Bots' pending approvals and notices are read whole.** A bot has at most
  one pending approval (`UQ_bot_approval_pending`) and one notice
  (`UQ_bot_notice_bot`), so the workspace's bots bound both reads and the
  cap of 100 only hid the rest. The other approval statuses keep it: no
  screen lists them.
- **Every failed run of the last 24 hours.** The console walks the runs
  read's pages, 100 at a time, up to 10, instead of reading the first 100;
  past that, or when a later page fails, it keeps what it read and says
  so.
- **Every pull request it shows, from the stored queue (added later the
  same day).** `GET /v1/pulls` is now read from the stored queue a page at
  a time (`design/pull-requests/pull-requests.md`, "the queue is
  stored"). The Inbox walks every page of `scope=requested` and
  `scope=mine`, 100 at a time, up to 10; past that, or when a later page
  fails, it keeps what it read and says so, with Try again. While a
  watched repository has not been read from GitHub whole yet it polls,
  and says the pull requests may not all be there yet, so a short queue is
  never read as nothing needing you.

## A number or an account that disconnects (2026-12-22)

The owner asked to be told when WhatsApp or the email disconnects. Until
then only the Settings row said so, and a bot simply stopped hearing or
failed on its next call. It is an Inbox item, not a browser notification
("No browser notifications") nor an email.

- **What lands.** A WhatsApp number that had been paired and is now
  `logged_out` or `unlinked`, and a Gmail account Google refused
  (`revoked`). Both rows keep `disconnectedAt`, set on the drop and cleared
  when it is back; the item is keyed by it (`whatsapp:<id>:<when>`,
  `gmail:<id>:<when>`), so Done hides this drop and the next one is new.
- **What does not.** A host that is offline and a device that is
  reconnecting come back alone. A number never paired, or being paired
  again, is already in the reader's hands.
- **How it arrives.** `whatsappAccount.changed` and
  `gmailConnection.changed` on the workspace stream, to the account's owner
  only, on the drop and on the return.
- **How it is answered.** Gmail's card has Reconnect, for that account.
  WhatsApp's goes to Settings, where the code is drawn, and says to turn the
  host on first when it is offline. Both count under a new Type,
  Connections.
- **The limit.** Google does not tell us it dropped a grant: it is found
  when a bot uses the account or the minute's poll reads it for a routine.
  An account nothing uses is not noticed. Telegram bots and Slack are not
  covered yet.
