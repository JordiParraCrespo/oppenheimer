---
title: Analytics
description: The Analytics rail item and its tabs, which share one range (today, 7, 30 or 90 days); the Sessions tab (how long your agents worked and waited on you, how fast you answered, starts, restarts, where sessions ran, and each session, task and project), and what it does not measure yet.
sidebar_position: 20
---

**Analytics** holds the numbers the product keeps, in tabs listed in its sidebar. Every tab reads the same range, picked at the top: today, 7, 30 or 90 days, ending today in your own calendar. Switching tabs keeps the range. The **GitHub** tab is described under [GitHub and pull requests](./github.md#analytics).

## Sessions

The **Sessions** tab answers one question: do your agents work, or do they wait for you?

Its figures come from what each session's agent reports about itself: working, blocked on you (a question or a permission), or idle at its prompt. A state lasts until the agent reports another one, or until its session stops, fails or closes. A day is your own midnight to midnight, so a wait that runs past midnight counts in both days.

The tiles at the top:

- **Waited on you**: how long agents sat blocked, waiting for an answer.
- **Median answer time**: from an agent becoming blocked to it working again, as a median, with the 75th percentile under it. A wait that ended another way (the agent went idle, or the session stopped) is not an answer.
- **Agent working time**.
- **Sessions started**, and how many were active in the range.
- **Failed starts**: sessions that failed before their agent ran.
- **Restarts**: an agent started again in the same session.
- **Sessions per task**, over the tasks that hold a session.
- **Pull requests followed**: those your agents asked to be woken by.

A session whose agent reported no state (an old runner, a session that never started) is **not reported**, never counted as zero.

Under the tiles:

- **Agent time**: working, waiting on you and idle hours per day.
- **Waiting on you**: the median and 75th percentile answer time per day, by the day the wait began, and the hour of the day you answer slowest once there are enough answers.
- **Starts**: sessions started per day by who started them (you, an automation, a review or a bot), the failed starts, and the starts per agent.
- **Where they run**: sessions by place (worktree, folder or cloud) and by host.
- A table **by session, task or project**: waited on you first, then working time, how long it was open, your own attended time, its cost at API prices, restarts and pull requests followed. A session row opens the session. A session in two tasks counts in both.

One read takes at most 90 days and the 500 most recently active sessions; past that, the tab says its numbers cover those 500.

What the tab does not measure yet:

- **Your prompts.** Typing at a session's terminal is not logged one prompt at a time, so the answer time is read from the agent's states, not from what you typed.
- **Pushed branches.** The runner does not report a push yet; the tab counts the pull requests a session followed instead.
- **Host uptime.** Hosts do not log when they connect and disconnect yet.
- **Previews**, which keep no history.
