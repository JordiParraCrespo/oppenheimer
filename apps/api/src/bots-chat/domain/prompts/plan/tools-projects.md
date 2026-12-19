<!-- What the project tools tell a model: each tool's description (named for the tool, its first line the index line), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-project-tools.factory.ts`, `bot-project-tool.mapper.ts` and `bot-project.policy.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: namesake-refusal -->

A project named "{{name}}" already exists: {{listed}}. Ask the person whether they mean that one; only if they want a second project with the same name, call again with allow_same_name true.

<!-- fragment: repository-installation-id -->

The installation id list_repositories or get_project shows. Required.

<!-- fragment: repository-github-repo-id -->

GitHub's repository id, from the same list. Required.

<!-- fragment: repository-base-branch -->

The branch its sessions start from, usually main. Required.

<!-- fragment: repository-is-default -->

Whether it is offered first for a new session; exactly one repository should be. Required.

<!-- fragment: repositories -->

The project's repositories, as a whole set, at most {{maxProjectRepositories}}: ids from list_repositories, one marked is_default when there are any, none twice. On update_project the ones left out are removed. Default: none on create_project, unchanged on update_project.

<!-- fragment: allow-same-name -->

Make or rename it even though another project has that name; only when the person said they want a second project with that name. Default false.

<!-- fragment: create-project -->

Makes a project, with its repositories and default host and agent.

Makes a project: a name and, optionally, the repositories its sessions usually work on and the host and agent a new session is offered. It answers the new project's id; to start work in its repositories, pass that project_id to start_cloud_session (start_session when the work needs a host). It refuses a name a project already has, archived ones included: ask the person which they mean before passing allow_same_name. When the person names a project loosely, call list_projects first; never guess between two.

Limits: up to {{maxProjectRepositories}} repositories.

<!-- fragment: create-project-next -->

To start work in its repositories, pass project_id {{id}} to start_cloud_session (start_session when the work needs a host), exactly as written here.

<!-- fragment: create-project-name -->

The project's name, as the person wrote it. Required.

<!-- fragment: create-project-default-host-id -->

The host a new session is offered (from list_hosts). Default none.

<!-- fragment: create-project-default-agent -->

The agent a new session is offered. Default none.

<!-- fragment: update-project -->

Changes a project's name, repositories, or default host and agent.

Changes a project. Only the fields you pass change, and null clears a default. repositories replaces the whole set, so read get_project first and pass back the ones to keep, with their ids. The slug never changes, the Unassigned project keeps its name, an archived project cannot be changed, and sessions already running are not touched. A rename onto another project's name is refused unless allow_same_name is true.

Limits: up to {{maxProjectRepositories}} repositories.

<!-- fragment: update-project-project-id -->

A project id from list_projects. Required.

<!-- fragment: update-project-name -->

The new name. Default unchanged.

<!-- fragment: update-project-default-host-id -->

The host a new session is offered (from list_hosts), or null to clear. Default unchanged.

<!-- fragment: update-project-default-agent -->

The agent a new session is offered, or null to clear. Default unchanged.

<!-- fragment: update-project-message -->

Nothing to change: pass at least one of name, repositories, default_host_id or default_agent.

<!-- fragment: archive-project -->

Archives a project: nothing new starts or lists in it, and its automations pause.

Archives a project. Nothing new can be started or listed in it, its automations are paused, and its tasks and closed sessions stay where they are. It is refused while the project has sessions that are not closed: move them with move_session, or close them first. Projects are never deleted; archiving is what the console calls deleting. It asks the person first, on every call, unless their permissions let it run, so make sure in the chat that they mean it. restore_project brings it back with its name and slug, but its automations stay paused until the person resumes them.

Limits: none.

<!-- fragment: archive-project-project-id -->

The project to archive (from list_projects). Required.

<!-- fragment: archive-unassigned -->

The Unassigned project is where work with no project goes, so it cannot be archived. Nothing changed.

<!-- fragment: archive-already-archived -->

Project "{{name}}" is already archived. Nothing changed; restore_project brings it back.

<!-- fragment: archive-open-sessions -->

Project "{{name}}" still has sessions that are not closed: {{listed}}. Nothing was archived. Ask the person whether to move them to another project (move_session) or close them first.

<!-- fragment: archive-project-archived-project-tasks -->

Archived project {{id}} "{{name}}". Its tasks and past sessions stay listed under it; list_projects shows it only with include_archived.

<!-- fragment: restore-project -->

Brings an archived project back, so work can start in it again.

Restores an archived project (list_projects with include_archived shows them). Work can be started and listed in it again, with its name, slug, repositories, tasks and past sessions as they were. The automations its archive paused stay paused until the person resumes them: say so, and point the person at them (list_automations with its project_id). Restoring an active project changes nothing. When the person names an archived project loosely and more than one fits, ask which.

Limits: none.

<!-- fragment: restore-project-project-id -->

An archived project id, from list_projects with include_archived. Required.

<!-- fragment: restore-not-archived -->

Project {{id}} "{{name}}" is not archived, so nothing changed. Work can already be started in it.

<!-- fragment: restore-project-restored-project-work -->

Restored project {{id}} "{{name}}"; work can be started in it again. The automations its archive paused are still paused.
{{describeProjectInFull}}

<!-- fragment: move-session -->

Moves a session to another project, or to Unassigned.

Moves a session to another project, or to Unassigned when project_id is null. Only the project it is filed under changes: the session keeps its id, history, state, worktree and branch, and a running agent is not interrupted. The move is recorded in the session's log. A closed session cannot be moved, nor one moved into an archived project. When the person names the session or the project loosely, find them with list_sessions or list_projects, and ask if more than one fits.

Limits: none.

<!-- fragment: move-session-session-id -->

The session to move (from list_sessions). Required.

<!-- fragment: move-session-project-id -->

The project to list it under (from list_projects), or null for Unassigned. Required.

<!-- fragment: move-session-workspace-has-unassigned -->

This workspace has no Unassigned project to move the session to. Nothing was moved; ask the person which project to use.

<!-- fragment: move-session-project-workspace-list -->

No project {{projectId}} in this workspace. Nothing was moved; list_projects names the ones there are.

<!-- fragment: move-session-project-archived-so -->

Project "{{name}}" is archived, so nothing new can be listed in it. Nothing was moved. Ask the person for another project.

<!-- fragment: move-session-session-already-nothing -->

Session {{id}} "{{name}}" is already in "{{name2}}". Nothing changed.

<!-- fragment: move-session-moved-session-from -->

Moved session {{id}} "{{name}}" from {{fromLabel}} to "{{name2}}" ({{id2}}). It keeps its id, history, state ({{state}}) and worktree; nothing on the host changed.

<!-- fragment: checked -->

{{field}}breaks the rule in that field's description

<!-- fragment: checked-refusal -->

Not a valid project, so nothing was saved: {{issues}}. Fix the fields named and call again.