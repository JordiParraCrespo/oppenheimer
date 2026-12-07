---
title: Projects and tasks
description: Projects (repositories, default host and agent, the Unassigned project, making, editing and deleting them in Plan → Projects) and the rest of Plan as built, the Tasks board, starting a session from a task, Milestones, Analytics' Work tab, and the Calendar with Google Calendar.
sidebar_position: 4
---

**Plan** is the rail item for organising work. Its sidebar has **Tasks**, **TODO**, **Milestones**, **Calendar** and **Projects**, and Plan opens on the one at the top. What needs you is in the [Inbox](./inbox.md), a rail item of its own.

## Projects

A project is a saved scope with a name, zero or more repositories (each with a base branch), and defaults for new sessions: a host, an agent, and which repositories are cloned by default. Sessions, tasks, milestones and automations are filed under a project.

- A project is metadata only. Moving a session to another project (**Move to project…** in the session's menu) changes nothing on the host: the folder, branch and running agent stay as they are.
- A session that names no project is listed under **Unassigned**, a project every workspace has. It cannot be deleted or renamed away.
- A project with no repositories is allowed: it holds folder sessions, terminal sessions, tasks and milestones.

**Plan → Projects** is where projects are made and edited: it lists each project with its repositories, **New project** in the header, and each project's settings. New session's project chip and the Project facet of the Sessions sidebar's filter menu also end in **New project…**; editing stays in Plan. The dialog has the name, the repositories (picked from what the GitHub App can reach; "Manage repository access" adds more on GitHub), and the optional defaults.

**Delete project** archives it: nothing new goes in it and the automations aimed at it are paused (they stay paused if it comes back). It is refused while the project has open sessions; move or delete them first. A deleted project's sessions and history stay.

## The Tasks board

**Plan → Tasks** is one board for the workspace, filtered by **Project** and **Milestone** at the top (each view remembers its filter on this device). Columns, in order: **Not started**, **In progress**, **In review**, **Done**. The header counts open, in progress, done and overdue tasks.

- **New task** (or `n`) opens the task dialog: title, notes, Status, Priority, Project, Milestone, Sessions, TODO day (the day it goes on your TODO list, apart from when it is due) and Due (a date with Today, Tomorrow, Next Monday, and an optional time).
- **Add task** at a column's foot adds a one-line task to that column under the current filter.
- Drag cards within and across columns. Ticking a card's checkbox moves it to Done.
- A card shows its title, notes, priority, project, milestone, due date (red when overdue) and its session line.

### Priority

A task can have a priority: **Urgent**, **High**, **Medium** or **Low**, or none, which is where every task starts. Each level has its colour: Urgent is a red square with an exclamation mark; High (orange), Medium (blue) and Low (grey) are three bars with three, two or one of them lit. Set it in the task dialog's **Priority** row, or choose None to take it off.

Priority never moves a card: a column keeps the order you dragged it into. **Add tasks** on TODO lists the most important first. A finished task no longer shows its priority.

Tasks have no assignee, since a workspace has one person. Tasks are Oppenheimer's own; there is no import from GitHub Issues or Linear.

## TODO

**Plan → TODO** is what you mean to work on, one day at a time (today unless you step to another day). A task's **TODO day** is separate from its **Due** date: a deadline does not have to be the day you work on it. For a day, the list shows:

- the tasks put on that day and those due on it, timed ones first;
- on today or a later day, open tasks put on an earlier day: they stay until they are done, so work that takes several days stays on the list ("on TODO since …");
- with **Include overdue** on, open tasks due before today.

A task ticked done stays on the day it was done. The dashed row at the foot adds a task put on that day with no due date, and **Add tasks** puts any open task on the day without changing its due date; it lists urgent work first. Clicking a task opens its dialog over TODO; clear its TODO day there to take it off the list.

A row's calendar button moves its TODO day: **Tomorrow**, or any day picked on the month it opens. A task due on the day shown, or overdue while Include overdue is on, has no such button: its deadline keeps it on the list whatever its TODO day, so change its due date in its dialog instead.

**Agents**: a task an agent is working on (one of its sessions running or queued) stays in its place on the list and shows its session's state. Other tasks with sessions show a mark saying why they need you, the most urgent first:

- **waiting on you**: one of its sessions is waiting on your answer;
- **failed**: one of its sessions failed;
- **ready to review**: the task is in the board's In review column;
- **agent stopped**: its sessions have stopped (idle or finished) and the task is still In progress.

A session finishing does not finish the task or move it to In review; only you do that. The count in the header and beside TODO in the sidebar is what is left on today's list, not counting the tasks an agent is working on.

The list keeps its order: a row stays where it was first drawn until you drag it by its grip. Ticking a task, an agent starting or stopping, or a change on the board never moves it, and a task new to the day joins at the foot. The order is kept on this device, per day.

## Tasks and sessions

A task is where work is asked for; a session is where it is done.

- **Start session** (on a card with no session, or in the dialog's Sessions row) opens a dialog with a prompt prefilled from the title and notes, and under it New session's row of pickers: **Where it runs** (a host, Claude Code cloud from a host, or Cursor's cloud, as one chip), the **Repository** (the project's) and the **Branch** to start from, or **Folder on host** and the **Folder** to open as it is (your home until you pick one), the **Permission** level, and at the right the **Agent and model** with its **Effort**. The session starts at the Auto permission level unless you pick another. If the host is offline the button reads **Queue session** and the session starts when the host is back.
- **Link existing** links sessions you already have; a session can be linked to several tasks.
- Starting or linking a session moves a task that is in Not started to **In progress**. No other move is automatic.
- The card's session line shows the linked session that most needs attention (Needs input first).

Deleting a task leaves its sessions as they are.

## Milestones

A milestone splits a project into stages with a target date (End of month and In 3 months are shortcuts). **Plan → Milestones** shows a project's milestones on a timeline, each with its progress: the share of its tasks that are done. A milestone without a target date has no place on the timeline but is still a filter on the board and a choice in the task dialog. Deleting a milestone keeps its tasks, without a milestone.

## Analytics: the Work tab

**Analytics → Work** shows how tasks, milestones and the To do list moved over the range picked at the top of Analytics (today, 7, 30 or 90 days, as your own calendar days), for every project or the one picked there. A project's **Stats** links to it with **Open in Analytics**. Everything is counted from Plan's log of changes, so a task deleted since still counts where it was done.

- **Tiles**: tasks completed and created; the median cycle time (from creation to done) with its 75th percentile under it; reopened; blocked now; on time (completed on or before the due date they had then, out of those that had one); done by agents; and cost per completed task: what the sessions on the completed tasks cost at API prices in those days, divided by the tasks. A tile with nothing behind it says why ("Not reported", "No price") rather than 0.
- **Throughput**: tasks created, completed by you and completed by agents, per day (per week on 30 and 90 days).
- **Where tasks wait**: the median time a task spent in To do, Doing and Review, by the week it left the column. A task counts once it moves on, so one still sitting in a column is not in it yet.
- **Milestones**: each open milestone's tasks done out of all, the day it reaches 100% at the pace of the last four weeks, and its target. Late ones come first.
- **The To do list**: for each day, the tasks planned for it (put on that day, or due that day, and not taken off To do) and how many were done that day. Moves of a task's TODO day are logged from the day this shipped, so the chart starts there and says "Measured from" that day.
- **By project or milestone**: completed, median cycle time, reopened, slipped (a due date moved later or off, or a milestone's target moved), your attended time on their sessions and their cost. A row opens Plan filtered to it.

## Calendar

**Plan → Calendar** is a month view with four layers you can switch in the sidebar:

| Layer | What it shows | Editable |
| --- | --- | --- |
| Personal | Events you create here (New event, or `n`): title, all day or times, notes | Yes; drag to another day |
| Google Calendar | Events from connected Google accounts, each in its account's colour | No: read-only, change them in Google |
| Task due dates | Tasks with a due date | Drag moves the due date |
| Automations | When scheduled automations will run (hourly ones are left off) | No |

The header counts the month's meetings, tasks due and automation runs. Times are read in your browser's time zone.

**Connecting Google Calendar**: use the Google Calendar card in the calendar's sidebar (**Connect Google Calendar**, then **Add account** for more, up to five). Nothing is written to Google. A Google event opens read-only, with **Open in Google Calendar**, and **Join meeting** when it is a Meet, Zoom, Teams or Webex meeting. Remove an account from the same card. There is no separate Settings page for it.

## What bots can do here

Bots can list and read projects, tasks and milestones, create and edit tasks (priority included) and move them between columns, create and edit projects, move sessions between projects, and archive (always asking first) or restore a project. They cannot read or edit the calendar. See [Bots](./bots.md).
