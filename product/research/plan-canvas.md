# A canvas for milestones and their tasks

The owner asked on 2026-12-23, from a screenshot of a strategy map (goals as
cards on a dotted ground, joined by lines), for a canvas on which they can
create a goal, like a milestone, that is divided between tasks. This note
says what that would take in Plan, and comes with one that works:
[`spikes/plan-canvas/`](spikes/plan-canvas/). It decides nothing.

**The answer.** It is a new view of what Plan already stores. A goal is a
milestone (renamed so on 2026-10-13), a task already belongs to one, and its
progress is already counted. A first version needs no migration, no new
endpoint and no canvas library. The one new thing to keep is where a
milestone was dragged to.

## The proof of concept

Open `spikes/plan-canvas/index.html` in a browser; it has no build and no
dependency, and keeps its data in that browser. It is not connected to
Plan's data.

- **New milestone** (or `n`, or a double-click on the ground) makes a card
  and puts the cursor in its name. Enter there opens the add line: a title
  and Enter makes a task, and a pasted list makes one task a line.
- Tasks hang under their milestone in up to three columns, past twelve
  behind "Show more". Ticking one moves the milestone's bar.
- Dragging a milestone moves it with its tasks; dropping a task on another
  milestone files it there. A card opens a panel with the task's or the
  milestone's fields as the API has them.
- Tasks with no milestone sit under a card of their own. Deleting a
  milestone sends its tasks there, as the API's foreign key does.
- Undo and redo cover every change. Arrow keys walk the cards, `t` adds a
  task, `0` fits everything in view; it works by touch, at phone width and
  in dark.

`check.mjs` drives all of that except touch and the arrow keys in Chromium.

## What Plan already has

Read from the code on 2026-12-23.

| The canvas needs | Today |
|------------------|-------|
| A goal with a name, a project and dates | `POST /milestones`, `PATCH /milestones/{id}` |
| Its progress | `doneCount` and `totalCount` on each milestone of `GET /milestones` |
| Its tasks | `GET /tasks?milestoneId=`, 200 a page at most |
| Dividing it into tasks | `POST /tasks` with `milestoneId` |
| Moving a task to another milestone | `PATCH /tasks/{id}` with `milestoneId`, and `projectId` when the project differs |
| Changes by bots while you watch | `task.changed` and `milestone.changed` on the workspace stream |
| The cards' look | `MilestoneCard` in the design system; the task card is Plan's board's |
| **Where a card sits** | **nothing** |

Three things follow that the proof of concept made plain:

1. **Order inside a milestone has no home.** A task's `rank` orders it in a
   board column, so reordering tasks under a milestone would move cards on
   the board. The canvas therefore shows them in board order and does not
   offer reordering.
2. **Loading tasks milestone by milestone is a request each.** With a project
   picked, `GET /tasks?projectId=` walked by page is a handful. The canvas
   should open on one project, or read a milestone's tasks when it comes
   into view.
3. **Undo is the canvas's own.** The API has no undo; a deleted milestone
   can only be made again under a new id. In the console a delete keeps the
   confirmation it has today.

## Drawing it: no library

| | What it gives | What it costs |
|---|---|---|
| Own code, as in the spike | Exactly this: pan, zoom, drag, the lines as CSS borders, nothing measured to draw them | About 1,100 lines with its styles, some 200 of them the pointer and zoom code we would own |
| [React Flow](https://reactflow.dev) (`@xyflow/react` 13.1.0, MIT) | Pan, zoom, selection, free edges, focusable nodes that arrow keys move | It [lays nothing out](https://reactflow.dev/learn/layouting/layouting): trees need dagre beside it, and cards measured first |
| tldraw 5.7.0 | A whole whiteboard | Its own licence, not an open-source one we use elsewhere; far more than this asks |

A milestone and its tasks are a tree two levels deep, which CSS lays out by
itself. React Flow earns its place when lines join any card to any other
(milestones that depend on each other) or the tree gets deeper. Its size in
our bundle was not measured.

**Speed, measured** in headless Chromium in a cloud container, the whole canvas
redrawn on every change:

| Milestones | Tasks | Tasks drawn | A tick redraws in | A frame while panning |
|---|---|---|---|---|
| 10 | 100 | 100 | 7 to 8 ms | 17 ms |
| 50 | 1,000 | 600 | 44 to 46 ms | 17 ms |
| 100 | 2,000 | 1,200 | 88 to 111 ms | 17 ms |

17 ms is the 60 Hz ceiling, so panning is free at every size. A tick
reaches the 100 ms that still reads as instant at about 100 milestones. React would redraw only the milestone that changed, which should
do better (inferred, not measured).

## What the reference does differently

The screenshot is Atlassian's strategy map. Two differences matter:

- **Goals nest.** An Atlassian goal has
  [sub-goals](https://support.atlassian.com/platform-experiences/docs/what-is-a-goal/),
  "functionally the same". Ours are one level. Nesting would need a parent
  on `milestone`, a rule against loops, and a decision on whether a parent's
  progress counts its children's tasks.
- **Progress is not the work's.** Atlassian says that with several work
  items linked to one goal, "progress won't be automatically calculated
  across all of them"
  ([source](https://support.atlassian.com/platform-experiences/docs/link-goals-and-projects-to-work-in-jira)).
  Ours is the share of tasks done, always. That is the better half to keep.

## Recommendation

Build it as a second way to see **Milestones**: a Timeline / Canvas switch on
that screen, not a new item in Plan's sidebar. In this order:

1. **The canvas over today's API.** One project at a time, own code, and the
   positions kept in the browser. No migration. This is where to learn
   whether it gets used.
2. **Positions on the server**, if it is used: they then follow the person
   to another device. Two nullable numbers on `milestone`, since a workspace
   has one owner.
3. **Start a session from a task card**, which the board already does. This
   is what a strategy map in Oppenheimer has that others do not: the tasks
   under a goal can be handed to agents from the picture.
4. **Sub-milestones**, only if milestones turn out too big to hold as one
   level.

Open for the owner: whether goals should nest from the start. The
recommendation is no; it is the one choice here that costs a migration and
is hard to take back.
