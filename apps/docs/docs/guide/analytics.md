---
title: Analytics
description: The Analytics rail item and its tabs, which share one range (today, 7, 30 or 90 days) and one project; the Work tab (tasks, milestones and the To do list), the Sessions tab (how long your agents worked and waited on you, how fast you answered, starts, restarts, where sessions ran, and each session, task and project), and what it does not measure yet; the AI tab (time, tokens, models, cost and tools); and where the GitHub tab is described.
sidebar_position: 20
---

**Analytics** holds the numbers the product keeps, in tabs listed in its sidebar. Every tab reads the same range, picked at the top: today, 7, 30 or 90 days, ending today in your own calendar. Beside the range, a **Project** picker narrows every tab that has projects to one project. The range and the project live in the address, so they survive a reload, and switching tabs keeps them.

The tabs, in the sidebar's order, are **Work**, **Sessions**, **AI** and **GitHub**.

## Work

The **Work** tab shows how tasks, milestones and the To do list moved over the range, for every project or the one picked. A project's **Stats** links to it with **Open in Analytics**. Everything is counted from Plan's log of changes, so a task deleted since still counts where it was done.

- **Tiles**: tasks completed and created; the median cycle time (from creation to done) with its 75th percentile under it; reopened; blocked now; on time (completed on or before the due date they had then, out of those that had one); done by agents; and cost per completed task: what the sessions on the completed tasks cost at API prices in those days, divided by the tasks. A tile with nothing behind it says why ("Not reported", "No price") rather than 0.
- **Throughput**: tasks created, completed by you and completed by agents, per day (per week on 30 and 90 days).
- **Where tasks wait**: the median time a task spent in To do, Doing and Review, by the week it left the column. A task counts once it moves on, so one still sitting in a column is not in it yet.
- **Milestones**: each open milestone's tasks done out of all, the day it reaches 100% at the pace of the last four weeks, and its target. Late ones come first.
- **The To do list**: for each day, the tasks planned for it (put on that day, or due that day, and not taken off To do) and how many were done that day. Moves of a task's TODO day are logged from the day this shipped, so the chart starts there and says "Measured from" that day.
- **By project or milestone**: completed, median cycle time, reopened, slipped (a due date moved later or off, or a milestone's target moved), your attended time on their sessions and their cost. A row opens Plan filtered to it.

## Sessions

The **Sessions** tab answers one question: do your agents work, or do they wait for you?

Its figures come from what each session's agent reports about itself: working, blocked on you (a question or a permission), or idle at its prompt. A state lasts until the agent reports another one, or until its session stops, fails or closes. A day is your own midnight to midnight, so a wait that runs past midnight counts in both days.

The tiles at the top:

- **Waited on you**: how long agents sat blocked, waiting for an answer.
- **Median answer time**: from an agent becoming blocked to it working again, as a median, with the 75th percentile under it. A wait that ended another way (the agent went idle, or the session stopped) is not an answer.
- **Agent working time**.
- **Sessions started**, and how many were active in the range.
- **Failed starts**: sessions that failed before their agent was seen running. A session whose terminal opened but whose clone, worktree or agent launch failed counts here; one that failed after its agent reported working, waiting or idle is a run that failed, not a failed start. After a retry, each attempt counts on its own.
- **Restarts**: an agent started again in the same session.
- **Sessions per task**, over the tasks that hold a session.
- **Pull requests followed**: those your agents asked to be woken by.

A session whose agent reported no state (an old runner, a session that never started) is **not reported**, never counted as zero.

Under the tiles:

- **Agent time**: working, waiting on you and idle hours per day.
- **Waiting on you**: the median and 75th percentile answer time per day, by the day the wait began, and the hour of the day you answer slowest once there are enough answers.
- **Starts**: sessions started per day (per week on 30 and 90 days) by who started them (you, an automation, a review or a bot), the failed starts, and the starts per agent.
- **Where they run**: sessions by place (worktree, folder or cloud) and by host.
- A table **by session, task or project**: waited on you first, then working time, how long it was open, your own attended time, its cost at API prices, restarts and pull requests followed. A session row opens the session. A session in two tasks counts in both.

One read takes at most 90 days and the 500 most recently active sessions; past that, the tab says its numbers cover those 500.

What the tab does not measure yet:

- **Your prompts.** Typing at a session's terminal is not logged one prompt at a time, so the answer time is read from the agent's states, not from what you typed.
- **Pushed branches.** The runner does not report a push yet; the tab counts the pull requests a session followed instead.
- **Host uptime.** Hosts do not log when they connect and disconnect yet.
- **Previews**, which keep no history.

## AI

The **AI** tab shows what your agents spent: attended and open time per day, tokens per day by model, each model's share and its cost at API prices, the tools they called, messages by hour, and a year of activity. Its table groups by project, task or session.

## GitHub

The **GitHub** tab, your review on watched repositories, is described under [GitHub and pull requests](./github.md#analytics).
