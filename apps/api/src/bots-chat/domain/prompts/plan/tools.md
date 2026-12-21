<!-- What the plan tools tell a model: each tool's description (named for the tool, its first line the index line), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-plan-tools.factory.ts`, `bot-plan-tool.mapper.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: list-projects -->

Lists the workspace's projects, with their ids and repository counts.

Lists the workspace's projects, newest first, with their ids, how many repositories each holds, and the host and agent a new session is offered there, and how many there are in all. Archived projects are left out unless include_archived is true. A task or session with no project goes under Unassigned, the project for work with no project. Use query to find a project by name or repository, and get_project for one project's repositories.

Limits: the first {{projectsLimitMax}} projects at most.

<!-- fragment: list-projects-include-archived -->

Also list archived projects, marked archived. Default false.

<!-- fragment: list-projects-query -->

Only the projects whose name, or one of whose repositories' owner/repo, holds this text, case-insensitive.

<!-- fragment: list-projects-hint -->

Narrow with query, or raise limit.

<!-- fragment: list-projects-no-match -->

No project matches.

<!-- fragment: list-projects-there-projects-task -->

There are no projects yet. A task with no project goes to Unassigned; make a project with create_project when the person wants one.

<!-- fragment: get-project -->

Reads one project: its repositories, default host and agent, and the ids to update it.

Reads one project: its name, its repositories with their base branches (the default marked), and the host and agent a new session is offered. Its installation_id and github_repo_id are the ones update_project takes back. For how its tasks stand, use plan_summary; for its sessions, use sessions_list with project_id.

Limits: none.

<!-- fragment: get-project-project-id -->

A project id from list_projects. Required.

<!-- fragment: list-tasks -->

Lists tasks on the plan board, filtered by project, milestone, column or due dates.

Lists tasks on the plan's board with their column, version, project, milestone, due date, priority and blocked reason. Filter by project, milestone, column (status) or due dates. For a task's notes and sessions, use get_task; for progress and what needs the person, use plan_summary. No tasks means none match the filters, not that the board is empty.

Limits: at most {{tasksLimitMax}} tasks per call.

<!-- fragment: list-tasks-project-id -->

Only tasks of this project (from list_projects). Default: every project.

<!-- fragment: list-tasks-milestone-id -->

Only tasks under this milestone (plan_summary or a task's milestone shows its id). Default: every milestone.

<!-- fragment: list-tasks-status -->

Only tasks in this column: {{columns}}. Default: every column.

<!-- fragment: list-tasks-due-from -->

Only tasks due on or after this day, YYYY-MM-DD. Default: no lower bound.

<!-- fragment: list-tasks-due-to -->

Only tasks due on or before this day, YYYY-MM-DD. Default: no upper bound.

<!-- fragment: list-tasks-limit -->

How many tasks to show, 1 to {{tasksLimitMax}}. Default {{tasksLimitDefault}}.

<!-- fragment: list-tasks-hint -->

Narrow by project_id, milestone_id, status or due dates, or raise limit.

<!-- fragment: get-task -->

Reads one task: its column, version, notes and the sessions working on it.

Reads one task: its title, column, version, project, milestone, due date, priority, blocked reason, notes, and the sessions working on it. Read it again before update_task or move_task when the version you hold may be old.

Limits: none.

<!-- fragment: task-id -->

A task id from list_tasks. Required.

<!-- fragment: plan-summary -->

Says where each project and milestone stands, and what needs the person.

Says where each project stands: tasks done of total, what is in progress, what needs the person (blocked, or past its due date in the person's time zone), the next task due, and each milestone's progress and target date. Pass project_id for one project. Projects with no task and no milestone are left out. For the tasks themselves, use list_tasks.

Limits: none.

<!-- fragment: plan-summary-project-id -->

Only this project (from list_projects). Default: every project.

<!-- fragment: plan-summary-project-has-tasks -->

That project has no tasks and no milestones yet. Add a task with create_task if the person wants one.

<!-- fragment: plan-summary-plan-empty-project -->

The plan is empty: no project has a task or a milestone yet. Add a task with create_task if the person wants one.

<!-- fragment: plan-summary-plan-tasks-done -->

Plan: {{done}} of {{total}} tasks done, {{doing}} in progress, {{needsInput}} need the person, {{milestonesCompleted}} of {{milestones}} milestones complete.

<!-- fragment: create-task -->

Adds a task to the plan board; it waits in the person's Inbox until they take it up.

Adds a task to the plan's board, at the end of its column (Not started unless status says otherwise). A task you make waits in the person's Inbox until they take it up. Without project_id or milestone_id it goes under Unassigned; a milestone brings its own project. Use list_tasks first when the task may already exist; to change one that does, use update_task.

Limits: title up to {{taskTitleMax}} characters, notes up to {{taskNotesMax}}.

<!-- fragment: create-task-title -->

What the work is, up to {{taskTitleMax}} characters. Required.

<!-- fragment: create-task-notes -->

Details, in Markdown, up to {{taskNotesMax}} characters. Default none.

<!-- fragment: create-task-status -->

The column to add it to: {{columns}}. Default {{defaultColumn}}.

<!-- fragment: create-task-project-id -->

The project to file it under (from list_projects). Default: the milestone's project, else Unassigned.

<!-- fragment: create-task-milestone-id -->

A milestone of that project. Default none.

<!-- fragment: create-task-due-date -->

The day it is due, YYYY-MM-DD. Default none.

<!-- fragment: create-task-due-time -->

HH:MM (24-hour) on the due day; needs due_date. Default none.

<!-- fragment: update-task -->

Edits a task's title, notes, project, milestone, due date, priority or blocked reason.

Edits a task. Only the fields you pass change, and null clears one. To change its column or its place in the column, use move_task. blocked_reason marks the task as waiting on the person; null unblocks it. Needs expected_version, the version you read with get_task or list_tasks: if someone changed the task since, the write is refused; read it again and decide again.

Limits: blocked_reason up to {{taskBlockedReasonMax}} characters.

<!-- fragment: update-task-title -->

The new title, up to {{taskTitleMax}} characters. Default unchanged.

<!-- fragment: update-task-notes -->

New notes, in Markdown; they replace the notes whole. Default unchanged.

<!-- fragment: update-task-project-id -->

File it under this project (from list_projects); a milestone of another project is dropped. Default unchanged.

<!-- fragment: update-task-milestone-id -->

A milestone (it moves the task to that milestone's project), or null to clear. Default unchanged.

<!-- fragment: update-task-due-date -->

The day it is due, YYYY-MM-DD, or null to clear. Default unchanged.

<!-- fragment: update-task-due-time -->

HH:MM (24-hour) on the due day, or null to clear. Default unchanged.

<!-- fragment: update-task-priority -->

urgent, high, medium or low, as for create_task, or null to clear. Default unchanged.

<!-- fragment: update-task-blocked-reason -->

Why it waits on the person, in a sentence, up to {{taskBlockedReasonMax}} characters; null unblocks it. Default unchanged.

<!-- fragment: update-task-message -->

Nothing to change: pass at least one field besides task_id and expected_version.

<!-- fragment: update-task-updated-task-now -->

Updated task {{id}} "{{title}}", now at v{{version}}.
{{describeTaskInFull}}

<!-- fragment: move-task -->

Moves a task to another column, or to a place in its column.

Moves a task to a column: todo, doing, review or done. It goes first in that column, or directly after another task there. Moving to done completes it and clears a blocked reason; moving out of done reopens it. Needs expected_version, the version you read. For anything but the column or the order, use update_task.

Limits: none.

<!-- fragment: move-task-after-task-id -->

Place it directly after this task of the target column. Default null: first in the column.

<!-- fragment: move-task-moved-task-now -->

Moved task {{id}} "{{title}}" to {{status}} ({{place}}), now at v{{version}}.

<!-- fragment: status -->

The column: {{columns}}. Required.

<!-- fragment: priority -->

How much it matters: urgent (drop other work for it), high, medium or low. Leave it off unless the person said so or it is plainly urgent. Default none.

<!-- fragment: expected-version -->

The version you last read the task at: list_tasks and get_task show it as "v<n>", and it changes each time the task changes. Required. If someone changed the task since, the write is refused: read it again and decide again.

<!-- fragment: describe-project -->

Unassigned: where work with no project goes

<!-- fragment: describe-project-in-full -->

(Unassigned: where work with no project goes)

<!-- fragment: describe-summary-project-tasks-done -->

Project {{projectId}}{{name}}: {{replace}}, {{done}} of {{total}} tasks done

<!-- fragment: describe-summary-next-due-open -->

- next due: no open task has a due date
