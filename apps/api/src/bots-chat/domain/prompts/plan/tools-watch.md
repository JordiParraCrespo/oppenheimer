<!-- What the plan watch tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-plan-watch-tools.factory.ts`, `bot-plan-watch.resolver.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: events-help -->

created (a task was added), status_changed (moved between Not started, In progress and In review), completed (moved to Done), reopened (moved out of Done), blocked, unblocked, deleted, rescheduled (its due date changed), reassigned (moved to another project or milestone), session_linked (a session was attached to it)

<!-- fragment: events -->

The changes that wake you. Default: {{taskWakeDefault}}. One of: {{eventsHelp}}.

<!-- fragment: purpose -->

Why you follow it, in a line; you are reminded of it when it wakes you.

<!-- fragment: plan-watch -->

Wakes you when a project's or a milestone's tasks change.

Subscribes you to the tasks of a project, or of one milestone of a project, so you are woken with a turn of your own when one of the events you chose happens (by default when a task is added, moves column, is done or reopened, is blocked or unblocked, or is deleted). There is no need to poll list_tasks. You are told which task changed, what changed and whether your person did it, never its notes: read those with get_task. Your own changes never wake you. Watching the same project or milestone again replaces its events and purpose. Stop with plan_unwatch; list_watches shows what you follow.

Limits: at most {{subscriptionsPerBot}} sessions, pull requests, projects and milestones followed at once.

<!-- fragment: scope -->

`project` (every task of a project) or `milestone` (the tasks under one milestone). Default `project`.

<!-- fragment: plan-watch-id -->

The project's id (from list_projects) or the milestone's (list_tasks and plan_summary show a task's milestone), as scope says. Required.

<!-- fragment: plan-unwatch -->

Stops waking you for a project's or a milestone's tasks.

Stops following a project's or a milestone's tasks: they no longer wake you. The project or milestone itself is untouched. Use list_watches to see what you follow.

<!-- fragment: plan-unwatch-id -->

A project or milestone you follow (from list_watches), as scope says. Required.

<!-- fragment: unwatched -->

You no longer follow {{scope}} {{id}}.

<!-- fragment: not-followed -->

You were not following {{scope}} {{id}}: nothing changed. list_watches shows what you follow.

<!-- fragment: follow -->

You follow the tasks of {{scope}} "{{name}}" ({{id}}) and will be woken on: {{taskEvents}}. End your turn now rather than wait for it.

<!-- fragment: watch -->

There is no {{scope}} {{id}} you can read: list_projects lists the projects, list_tasks names each task's milestone. Call again with one of those ids.

<!-- fragment: assert-room -->

You already follow {{subscriptionsPerBot}} sessions, pull requests, projects and milestones. Stop one you no longer need first: list_watches shows them.
