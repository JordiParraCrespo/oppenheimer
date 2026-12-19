<!-- What the watch tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-session-watch.resolver.ts`, `bot-watch-tools.factory.ts`, `bot-watch-tool.mapper.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: handed-off -->

You are subscribed to it. You will be woken if it has not got going after a few minutes, when its task needs input or ends, and for looks at how it is going while it runs. End your turn now and report that it has started; do not wait for it.

<!-- fragment: not-followed -->

You are not watching it: nothing will wake you for it. Read how it goes with get_session or sessions_read, or follow it with watch_session if you need to know when it ends.

<!-- fragment: follow -->

It could not be watched ({{reason}}), so nothing will wake you for it. Read it now with get_session, and use check_back if you must come back to it.

<!-- fragment: store-session-closed-there -->

Session {{sessionId}} is closed: there is nothing left to follow. Read how it ended with get_session.

<!-- fragment: store-already-follow-sessions -->

You already follow {{subscriptionsPerBot}} sessions and pull requests. Stop one you no longer need with unwatch_session (list_watches shows them), then try again.

<!-- fragment: watch-terminal -->

Only a session has a terminal to watch. Watch a session on a host with a pattern, or drop the pattern.

<!-- fragment: watch-session -->

Follows a session so you are woken when its task needs input or ends.

Subscribes you to a session: you are woken with a turn of your own when its task needs input, finishes, fails or is stopped, so you need not check on it or be asked. Sessions you start with sessions_start, prompt with send_to_session or unblock with answer_session are followed already; use this for any other. While the task you follow runs you are also woken for looks at how it is going (see the answer for when), and check_in_minutes adds one look at a time you choose. until decides which tasks count; pattern adds a watch on the terminal of a session on a host. Use list_watches to see what you follow and unwatch_session to stop.

Limits: at most {{subscriptionWakeLimit}} wakes per watch, matches included, and {{subscriptionsPerBot}} watched sessions and pull requests in all.

<!-- fragment: watch-session-session-id -->

The session to follow (from sessions_list). Required.

<!-- fragment: watch-session-until -->

"task" (default) follows the task running now, or the next one if none is; "closed" follows every task until the session is closed.

<!-- fragment: watch-session-purpose -->

Why you follow it, in one line; you are reminded of it when it wakes you. Optional.

<!-- fragment: watch-session-pattern -->

A regular expression (RE2: no lookaround or backreferences) for a new line of the terminal that should wake you, such as "FAIL|Error" or "Tests: \d+ passed". Optional; host sessions only, a cloud session has no terminal. You are told it matched and how often, never the line: read the session to see why.

<!-- fragment: watch-session-check-in-minutes -->

One extra look at its running task this many minutes from now, even if nothing has happened. Optional; for when you told the person you would check back at a time.

<!-- fragment: watch-session-answer -->

You follow session {{sessionId}} "{{sessionName}}": {{follows}}. {{now}} You will be woken when a task you follow needs input, finishes, fails or is stopped; end your turn now rather than wait for it.

<!-- fragment: watch-session-answer-every-task -->

every task, until the session is closed

<!-- fragment: watch-session-pattern-answer -->

You are also woken when its terminal prints a new line matching “{{pattern}}”: you are told it matched, not the line.

<!-- fragment: watch-session-pattern-runner-too-old -->

{{watching}} Its host's runner is too old to watch a terminal, so the pattern will not fire until it is updated: {{advice}}.

<!-- fragment: watch-session-pattern-host-offline -->

{{watching}} Its host is offline; the pattern watch starts when it reconnects.

<!-- fragment: unwatch-session -->

Stops following a session, so it no longer wakes you.

Stops following a session: you are not woken for it again, and its terminal watch, if it had one, goes too. The session itself keeps running. Use it when the task no longer needs you, or to free one of your {{subscriptionsPerBot}} watches. To see what you follow, use list_watches.

<!-- fragment: unwatch-session-session-id -->

A session you follow (from list_watches). Required.

<!-- fragment: unwatch-session-longer-follow-session -->

You no longer follow session {{sessionId}}.

<!-- fragment: unwatch-session-were-following-session -->

You were not following session {{sessionId}}.

<!-- fragment: list-watches -->

Lists the sessions, pull requests, projects and milestones you follow.

Shows what you follow: each session, pull request, project or milestone, why, until when or on which changes, and how many times it has woken you. Use it before unwatch_session, when you reach the watch limit, or when the person asks what you are waiting on. To read a session itself use get_session; a pull request, get_pull_request; a task, get_task.

<!-- fragment: list-watches-follow-sessions-pull -->

You follow nothing right now: no sessions, pull requests, projects or milestones.

<!-- fragment: list-watches-session-line -->

session {{sessionId}} [{{parts}}]{{purpose}}

<!-- fragment: list-watches-pull-request-line -->

pull request #{{number}} of {{repository}} (repository id {{githubRepoId}}) [{{parts}}]{{purpose}}

<!-- fragment: wait-for-session -->

Waits inside this turn, up to {{sessionWaitMaxSeconds}} seconds, for a short session task to need input or end.

Waits until a session's current task needs input, finishes, fails or is stopped, or the session is closed, and answers at once if it already has. Use it only for a task short enough to report in this reply: for anything longer, end your turn instead, and watch_session wakes you when it ends.

Limits: at most {{sessionWaitMaxSeconds}} seconds a wait and {{sessionWaitsPerTurn}} waits a turn.

<!-- fragment: wait-for-session-session-id -->

The session to wait on (from sessions_list). Required.

<!-- fragment: wait-for-session-seconds -->

How long to wait at most, in seconds: {{sessionWaitMinSeconds}} to {{sessionWaitMaxSeconds}}. Default {{sessionWaitDefaultSeconds}}.

<!-- fragment: wait-for-session-have-waited-times -->

You have already waited {{sessionWaitsPerTurn}} times this turn. Watch the session with watch_session and end your turn; it wakes you when the task ends.
