# Plan: the product

What `Tasks.dc.html` draws, read as product rules. Where the frames
are prototype shortcuts (seed data, `localStorage`, stale model names)
this note says what the real thing does instead.

## 1. Where it lives

- **Rail.** Plan is the third rail item (icon `check-circle`), after
  Sessions and Automations, with the count of open tasks (not Done) on
  its tooltip.
- **Sidebar.** Two sections, **Tasks** (open count) and **Calendar**
  (today's event count). Under Tasks: **Projects**: All projects, each
  project with its open count, and Unassigned, plus "+" for New project.
  Under Calendar: the layer toggles (`plan-calendar.md` §1) and the Google Calendar connection
  card. Since 2026-11-05 the sidebar's views also hold **Projects**
  (`/plan/projects`, with the workspace's project count): the one place
  projects are made and edited, a row per project with its repositories
  and its settings (the project dialog), and New project in the header.
  The Sessions sidebar no longer makes or edits projects. Since 2026-11-08
  (the `Tasks` artboards of that day) each project is a card instead of a
  row: its repositories and whether one of its sessions needs you or is at
  work. A card opens the project's page, `/plan/projects/<id>`, with a way
  back to the cards, Settings (the project dialog), its milestones with how
  far each is, the tasks that wait on a person and the ones in progress.
  Since 2026-11-09 the page also has Stats (`?view=stats`, `plan-milestones-stats-accounts.md` §4 for one
  project): tasks completed and created per week, and tokens and cost once
  sessions report them, over a period against the one before.
  Since 2026-12-07 the views also hold **Artifacts** (`/plan/artifacts`,
  with how many pages the workspace keeps), the gallery of the pages the
  bots published, moved here from a rail item of its own
  (`../bots/artifacts.md`); it is left out while the `artifacts` flag is
  off, and Plan never opens on it then.
- **Routes.** `/plan` (the board, `?project=<slug>&goal=<id>`),
  `/plan/calendar` (`?month=2026-10`), and `?task=<id>` on either to open
  a task's dialog, which is the deep link the session header uses. The
  `/tanstack-routing` skill places them.
- **Keyboard.** `n` opens New task on the board and New event on the
  calendar, outside inputs.

## 2. The board

- **Header.** The title is "Tasks", the project's name, or "Unassigned".
  Under it: *n open · n in progress · n done · n overdue*, where the
  overdue count (red) is open tasks whose due date has passed. **New
  task** on the right.
- **Goals strip** (above the columns). One card per goal in the filtered
  project(s): name, project and target date, a progress bar and "*done* /
  *total* tasks" with its percentage, green at 100%. Clicking a goal
  filters the board to it (and back); "…" opens Edit goal. **New goal**
  on the strip's header.
- **Columns**, in this order: **To do**, **In progress** (amber), **In
  review** (hollow dot), **Done** (green), each with a count and "+".
  (Changed 2026-11-05: the board first had **Later** before To do; Jordi
  dropped it for **In review**, where finished work waits to be looked at
  before Done. Tasks in Later moved to the end of To do.)
  (Changed 2026-11-12: the first column is labelled **Not started**, so
  "To do" no longer names it as well as the TODO view; its value is still
  `todo`. `plan-calendar.md` §6.)
- **A card** shows: a done checkbox, the title, notes (two lines, hidden
  when done), the project (only under All projects), the goal (unless
  filtered to it), the due date as Today / Tomorrow / Yesterday / *Oct 7*
  with the time if set (red when overdue, strong within a day), and the
  **session line** (§4). A Done card is struck through and drops notes
  and due date.
- **Interactions.** Drag a card within and across columns (it lands
  where dropped, FLIP-animated); tick the checkbox to move it to the
  top of Done, untick to the top of To do; "Add task" at a column's foot
  is an inline one-line composer (Enter adds, Esc cancels) that files the
  task under the current project and goal filter; clicking a card opens
  its dialog. Escape cancels a drag.
- **Done keeps the past week** (decided 2026-11-09, answering open
  question 2). The column shows the tasks finished since local midnight
  seven days ago; the older ones fold under **Show *n* older** at its
  foot, which opens them in board order (`?older=1`, so the open column
  is a link) and turns into **Hide older**. Nothing is archived or
  deleted: the header still counts every done task, and an older one is
  one click away. It is Linear's "completed issues: past week" display
  option, not its auto-archive: archiving (out of search, restorable) is
  a later step once Done's history needs leaving the board entirely.
- **Each column is read a page at a time** (decided 2026-12-19, at the
  owner's word: "Show more per column: each column asks for its own first
  page by status, Show more loads the next, and the column head shows the
  API's count"). The board no longer reads every task: each column asks
  `GET /v1/plan/columns/{status}` for its first 50 cards in board order
  (rank), narrowed by the board's project and milestone filter, with the
  column's total; the head shows that total, and **Load more**, a quiet
  row on a card's frame right after the last card read, reads the next 50
  by a keyset cursor (the last rank read); a hairline then separates it
  from the column's Add task, the last row of the column (the user's
  reference, 2026-12-19). A page that fails keeps the cards already shown
  and says so where Load more was, with Try again. A card this client adds
  or moves past the pages read (Add task at the foot, Move to, a drop under
  the last card) stays drawn after the column is read again, until a page
  reaches it or it leaves. A card dragged or ticked across
  columns leaves one column's pages and enters the other's at once, both
  counts moving, and goes back if the API refuses; the columns are read
  again once the move settles, and on every task change the workspace
  event feed reports. On the web board this replaces Done's **Show *n*
  older** fold above: Done is paged like the others, newest-ranked first
  as dragged. The phone app's board still read the whole list and
  folded Done by the week; it pages its columns too since (below).
  The header's counts (open, in progress, done, overdue) are the API's
  too, `GET /v1/plan/counts`, under the same filter and against the
  reader's day (`today`), so overdue turns at the reader's midnight and a
  task due today is not overdue; the Milestones header, Plan's nav and the
  console rail read their open count there. **Move to** sends each card
  to the end of its column (`position: 'end'` on the move), so cards land
  after the column's last card, read or not.
  Still reading the whole list on that day (`GET /v1/tasks`), left for later: the
  filter menus' per-project and per-milestone counts, the TODO view's
  counts (Plan's nav reads them, so Plan's sidebar still reads the whole
  list), the TODO list, the project overview, the task dialog's and the
  TODO picker's task lists, the milestones timeline, Start session's task
  list, the Calendar's task items and counts, the Inbox's agent-made
  tasks, the phone app's board and task screen, and the API's own plan
  summary. Each needs a count or a narrowed read of its own before the
  whole list can go.
- **No reader holds the whole task list** (decided 2026-12-19, closing
  the list above). `GET /v1/tasks` answers one page in board order
  (status, then rank), `{ data, meta: { total, limit, nextCursor } }`,
  50 unless asked and 200 at most, walked by a keyset cursor on
  `(status, rank)` that refuses one it did not issue (a column's among
  them) as a 400. It narrows in SQL by `projectId`, `milestoneId`,
  `sessionId`, `dueFrom`/`dueTo`, `status` (a comma list), `blocked`,
  `awaitingTriage` (not triaged and not done) and a To do day
  (`todoDay`, `today`, `timeZone`, all three or none: the tasks the day
  may list, its own, those carried from an earlier focus day, the
  overdue ones, and those done that day in the reader's zone; see the
  update below for who decides it). `GET /v1/plan/breakdown`
  counts the tasks in all and per project and per milestone, with how
  many are done. Each reader asks for what it draws: the filter menus'
  counts and the milestones timeline's progress read the breakdown; To
  do, its counts in Plan's nav and the Add tasks picker read the day
  (the picker also the open columns, `status=todo,doing,review`); the
  Calendar reads its window by due date; the Inbox the tasks awaiting
  triage; a project's page its blocked tasks and those in progress; the
  task dialog and Start session the one task (`GET /v1/tasks/:id`, gone
  when it answers 404); the phone's board its four columns a page at a
  time with **Load more** and the header counts from `GET /v1/plan/counts`,
  its task screen the one task. A narrowed read walks the pages up to
  2,000 tasks; a page that fails or that bound says so above what was
  read, never as an empty list. `opp tasks list` walks the pages
  (`--status` asked of the API) and says when it listed fewer than the
  total; the MCP server's `list_tasks` and the bots' tool take a page.
  The API's own plan summary still reads the workspace's tasks whole on
  the server, left for later.

  Update 2026-12-20: three of these have one owner each. The walk is
  one function, `walkPages` in `@oppenheimer/shared/paging` (the bound,
  each task once by its id, the first page failing as the read failing
  and a later one keeping what was read and saying it stopped short),
  which the console's reads and `opp tasks list` both call with the one
  bound, `TASK_WALK_PAGES_MAX`. Which tasks are on a To do day is one
  rule, `todoReasonsOf` in `@oppenheimer/shared/plan`: the console
  orders and narrows the day by it, and the API's `todoDay` read answers
  exactly the tasks it gives a reason, held to it case by case against
  Postgres; the console no longer decides membership on its own. A
  project's page reads its tasks in one walk, `blockedOrDoing=true`
  (waiting on a person or in progress), and splits them into Needs
  input and In progress, a task blocked while in progress under Needs
  input only, where it walked twice and merged the two.

## 3. The dialogs

- **Task** (New task / Edit task): title, notes, then rows for
  **Status** (the four columns), **Project** (None and every project),
  **Goal** (None and the goals of the chosen project; picking a goal sets
  its project, changing project clears a goal from another),
  **Sessions** (§4), and **Due**: a date picker with Today, Tomorrow,
  Next Monday and Clear, plus an optional time on a 15-minute grid
  (choosing a time with no date picks today). Footer: Delete task,
  Cancel, Save / Add task. Enter saves.
- **Goal**: name ("What are you aiming for?"), **Project** (required;
  goals have no None), **Target** date with End of month and In 3
  months. Changing a goal's project moves its tasks with it; deleting a
  goal keeps its tasks and clears their goal.
- **Project** (from Plan's sidebar): name only in the frame. The real
  one is the console's existing New project dialog
  (`../console/screens.md`), so a project made here has default
  repositories, host and agent like any other.
- "None" in the frames is **Unassigned**: the workspace's Unassigned
  project, as for sessions (`../foundations/api-modules-and-data-model.md`).

## 4. Tasks and sessions

The point of Plan over any other board: a task is where work is asked
for, and a session is where it gets done.

- **Start session** (hover a card with no session, or the dialog's
  Sessions row) opens a launch dialog: "For "*task*"", a prompt
  prefilled with the title and the notes, and choices for
  **Repository** (the project's default repositories, with their base
  branch), **Host** (with its live dot), **Agent** and **Model** (with a
  one-line description). ⌘↩ starts. The session is named after the task's title
  (cut to what a session name holds, 200 UTF-16 units), and the namer, which renames
  only a title it derived, leaves it (2026-12-19). The defaults are the project's.
  Model and agent lists come from `packages/shared/src/agents/catalog.ts`,
  not the frame's names. **Branch**, **Permission** and **Effort**
  (added 2026-11-30, not in the frames) are New session's own pickers:
  the branch the worktree starts from (the repository's base branch until
  one is picked), the permission level on a host for an agent that takes
  one (Auto by default), and the effort slider on the engine button for a
  model that has one, on a host. They sit as New session's foot row
  does, one line under the prompt: the host and where on it as one chip
  (a row per host for each place that needs one), the repository, the
  branch and the permission level on the left, the agent, model and
  effort at the right end; in the dialog's width the row wraps rather
  than cutting a label short. **Where it runs** (added
  2026-10-29, not in the frames) is on a host, Claude Code's cloud from a
  host (Claude Code only), or Cursor's cloud with no host and on a task
  (`../sessions/cloud-agents.md`, "Tasks and automations").
  **No repository** (added 2026-11-09) heads the Repository chip and is
  the default for a project with none: on a host the session is a folder
  session in the host's home, as Open terminal starts (`../sessions/session-places.md` §3), so an
  offline host, which cannot say where home is, holds the start. A cloud
  starts from a repository, so there it is not offered. Since 2026-11-30
  it reads **Folder on host**, as New session's place does, and brings
  New session's folder chip: the host's folders read through its runner,
  opening on home (`~`), and the session opens in the folder picked,
  as it is, nothing cloned. A folder picked needs no word from the host
  about home, so an offline host queues it like any other start.
- **One status rule for attaching a session.** Start and Link existing
  both link the session, and both move a task that is in To do (Later, before 2026-11-05)
  to **In progress**; In progress and Done stay as they are. So a card
  never shows a live session line while it sits in To do. The move is
  conditional on the status the person saw when they clicked: if the
  card was dragged elsewhere in the meantime, the session is linked and
  the status is left alone (`plan-tasks-and-goals.md` §5). (`plan.md`, decided 4)
- **Offline host.** If the chosen host is offline, a note says "*host*
  has been offline for *2 days*. The session waits as Queued and starts
  when its runner reconnects.", and the button reads **Queue session**.
- **Link existing** opens a searchable picker of the workspace's
  sessions not already linked to this task, the task's project's first
  ("In *project*"), then "Other sessions". A session can be linked to
  more than one task. Each linked row shows its state and age, opens the
  session, and unlinks with ×.
- **Worked by** (added 2026-11-30, asked for by the owner): when a bot
  started any of a task's linked sessions (a closed one included), the dialog shows a Worked by
  row above Sessions, one line per bot (its face, its name, newest link
  first, each bot once) with **Open chat**, which opens that bot's chat
  inside Plan (`/plan/bots/<bot>`). The chat is where the bot says what it
  did and asks what it needs; the sessions stay below as the way to the
  code, each a bot started wearing that bot's face. Who works a task is
  read off its sessions (`work_session.botId`, now in the session's
  response), not stored on the task: workspaces are personal and tasks
  have no assignee (§6), and a bot that has started no session for a
  task yet is not shown. A read that fails says so in the row with Try
  again rather than showing no bot. Not yet: opening the chat at the turn where the
  bot took the task up.
- **On the card**, the session line shows the linked session that most
  needs attention (Needs input, then Running, Failed, Idle, Completed),
  its name, and "+n" for the others; clicking it opens that session.
- **In the session**, nothing names the task: the "Back to task" chip
  that led the session's bar was removed on 2026-11-30 at the owner's
  request (`decisions.md`). The way from a session to its task is Plan.

## 5. Questions the frames answer

1. *What is a card?* A **task**, stored, that may start sessions or link
   existing ones, not a view of sessions. Sessions with no task stay off
   the board.
2. *Do columns move on their own?* Only when a session is attached
   (→ In progress, §4). Every other move is a person's.
3. *Does a card seed the prompt?* Yes: title and notes, editable before
   starting.
4. *Per project or per workspace?* One workspace board, filtered by
   project (and by goal); All projects is the default.
5. *Import from GitHub Issues or Linear?* Not in the frames. Ours only;
   a later source.

## 6. Not in the frames, decided here

- **Who.** Workspaces are personal, so tasks have no assignee. Every row
  records who created it, so teams later add an assignee column, not a
  migration of meaning.
- **Archived projects.** (As built, archiving is not blocked by tasks;
  see `plan.md` "As built".) Archiving is already refused while a project
  has open sessions; it is also refused while it has open tasks (not
  Done), with the same "move or finish them first" copy. Its Done tasks
  and its goals stay, and leave the board with the project.
- **Closed sessions.** Sessions are closed, not deleted (`resolved`);
  a closed session stays linked and reads Completed on the card.
- **Empty states.** A workspace with no tasks shows the columns with
  their Add task rows and a goals strip that says "No goals yet" with
  New goal. The frames have no empty state drawn; it needs one in the
  next export.
- **Strings.** All copy goes into `packages/translations`.
- **Filters stick, like a Notion view's** (owner's ask, 2026-11-05). The
  board's Project and Milestone filter and Milestones' Project filter are
  still the address, but each view remembers the one it was left with on
  this device (`localStorage`), and a visit with no filter in its address
  takes it back. A link that names a filter wins and becomes the
  remembered one; Clear is remembered too, so it sticks. Per device, not
  per account: a filter is a reader's view, and nothing here is shared.

## Open questions

1. A task's due date and time are wall-clock ("Oct 7 · 09:00"), read in
   the viewer's browser timezone; the API stores no user timezone today
   (`apps/api/src/profile/application/locale.resolver.ts`). Fine while
   nothing fires on a due time. A reminder email or a Slack nudge (0.4)
   would need a stored timezone first.
2. ~~Should Done tasks age off the board (e.g. after 14 days, behind
   "Show older")?~~ Answered 2026-11-09: after 7 days, behind "Show
   *n* older" (§2).
3. Does a goal ever close (achieved / missed), or is 100% enough?
