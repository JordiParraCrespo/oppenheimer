---
title: Analytics
description: The Analytics rail item and its tabs, which share one range (today, 7, 30 or 90 days) and one project; the Work tab (tasks, milestones and the To do list), the Sessions tab (how long your agents worked and waited on you, how fast you answered, starts, restarts, where sessions ran, and each session, task and project), and what it does not measure yet; the AI tab (time, tokens and cost of sessions and bots by source, efficiency, and its Models, Tools and Limits pages); where the GitHub tab is described; and the Bots tab (what your bots did on their own, what it cost, how often they needed you, and every automation's runs).
sidebar_position: 20
---

**Analytics** holds the numbers the product keeps, in tabs listed in its sidebar. Every tab reads the same range, picked at the top: today, 7, 30 or 90 days, ending today in your own calendar. Beside the range, a **Project** picker narrows every tab that has projects to one project; Bots has none, so it shows no picker. The range and the project live in the address, so they survive a reload, and switching tabs keeps them.

The tabs, in the sidebar's order, are **Work**, **Sessions**, **AI**, **GitHub** and **Bots**.

Each tab opens on a row of tiles, one figure each. A tile's colour and icon say what kind of figure it is: blue for time, teal for what came of the work, violet for counts of things done, green for tokens and cost, amber for the plan's limits. Where the tab reads that figure day by day, a small line beside it draws the days of the range; where a day's figure was not measured (the plan's limits, the time to answer), the line leaves a gap rather than dropping to zero, and a range of one day is a dot. A figure that is a median over the range, a count of right now or not measured at all has no line. The tiles do not compare the range with the one before it, except on GitHub, which always has, and the tools first used in this range on AI's Tools page.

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

The **AI** tab answers what the AI costs you. It counts the agents in your sessions and your bots together, and splits every figure by where it came from. It has four pages, listed under **AI** in the sidebar; each keeps the range and the project.

When you pick a project, the bots are left out, since a bot works for the workspace and has no project, and the page says so.

### Overview

- **Tiles**: your attended and open time, tokens, cost at API prices, the weekly limit and 5-hour window you used, messages and tool calls. Tokens, cost and tool calls total the sessions and the bots and show each under the figure. Messages are the sessions' model responses; the bots' chat messages are shown beside them, never added, because they are not the same thing.
- **Cost by source**: the cost per day of the sessions and of the bots.
- **Efficiency**: the cache hit rate (cache reads as a share of all input, sessions and bots apart), the tokens a session's model response read and wrote, cache included, and the bots' messages.
- Then a year of activity, the busiest models and hour, time and tokens per day, the tools (a bot's tool is marked as a bot's), and a table by project, task or session.

A bot's cost is priced like a session's: its tokens are kept with its fresh input apart from its cache reads and writes, the way sessions count them, and they are read from the bots' own record, so clearing a bot's chat does not remove its spend.

### Models

Each model's tokens and cost per day, the cache hit rate per day of the three busiest models, and a row per model: who ran it (the session agents and how many bots), the sessions' and the bots' tokens apart, messages, cache hit rate and cost.

### Tools

Tool calls with the sessions and bots apart, how many failed, how many tools were used and how many are new against the range before. Then the calls per day by source, the MCP servers the agents called, the tools that grew or appeared, the failure rate by tool (tools with at least 5 calls and reported failures), and every tool against the range before. A bot's tools are its own and sit under no MCP server. An agent that does not say which calls failed shows "Failures not reported", not 0.

### Limits

The plan's weekly and 5-hour windows, as Claude Code and Codex report them while a session runs. The bots' readings are not kept, so they are not counted here, and a window belongs to an account, not a project, so the page shows every account whatever project is picked.

- **Tiles**: the weekly limit used, this week's pace in points a day and where the week ends at that pace, the day it runs out at that pace ("Does not run out at this pace" when it lasts), and how many weeks and 5-hour windows reached 100%. When a figure cannot be read (no reading, no reset time from the agent, or the week reset after the last reading) the tile says why.
- **Weekly window** and **5-hour window**: each account's use over the range as a curve, each drop to 0 a reset, with the resets, the windows that reached 100% and the day it is measured from listed under it.

## GitHub

The **GitHub** tab, your review on watched repositories, is described under [GitHub and pull requests](./github.md#analytics).

## Bots

The **Bots** tab answers: what do my bots do without me, and does it work? Bots belong to the workspace, not to a project, so the tab has no project picker.

Its figures come from a ledger the bots keep as each turn, card and goal ends: counts and outcomes only, nothing of the conversation. Clearing a bot's chat leaves it whole; deleting the bot removes its history.

The tiles at the top:

- **Turns**: bot turns that ended in the range, with how many were cancelled and how many failed.
- **Ended well**: the share of those turns that completed. With no turn ended it says so, not 0%.
- **Cost at API prices**: what the bots' tokens, in turns and outside them (a goal's review, a summary), would cost at list prices. A model with no price is left out and named as such; if none has a price, the tile says **No price**.
- **Approvals asked**: the permission cards the bots put to you, with how many you approved and how many questions and forms they asked besides.
- **Median time to decide**: from a card asked to your answer, with the 75th percentile under it. A card that expired or went with a cleared chat was never decided and is not counted.
- **Goals met**, out of the goals that ended.
- **Automation runs**: every automation's runs, those that wake a bot and those that start a session, with the skipped and failed ones.
- **Artifacts made**: the artifacts made in the range that you still keep; a deleted one is not counted.

Under the tiles:

- **Why bots woke**: turns per day by what started them: your message, decision or answer, a routine, a subscription, a goal, a loop, a check back, or Telegram, WhatsApp, Slack and GitHub. Everything but what you sent ran without you asking in the moment.
- **How turns end**: completed, cancelled, and failed by reason (usage limit, credential, context full, and the rest), each reason with what fixes it.
- **Waiting on you**: what each bot asked you, by tool, most asked first, with how many you approved or answered and your median and 75th percentile time to decide. A permission you approved every time, three times or more, is named a candidate for auto, with a link to that bot's permissions, when it is one you can allow: a tool decided call by call, such as merging a pull request or sending mail, is never named.
- **Automations**: runs per day, dispatched, skipped and failed, then each automation with why its runs were skipped. A bot's routine opens its bot's routines, a session's automation opens itself. Session runs also show on Sessions, as starts by an automation.
- A table **by bot**: turns, the share that ended well, tokens, cost, tool calls, cards asked and the median turn time with its 75th percentile. A row opens the bot.

With no bot yet, the tab says what bots are for and offers **New bot**. With bots but nothing in the range, it says so; pick a longer range to see earlier work. One read covers at most 90 days.
