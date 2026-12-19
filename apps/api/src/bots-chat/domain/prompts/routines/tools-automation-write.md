<!-- What the automation writes tell a model: `automations_create` and `automations_run`, their parameters and their answers and refusals, from `bot-automation-write-tools.factory.ts`. New 2026-12-19 (#1352, decisions 6 and 7): a bot could read automations but not make or run one. The routine-vs-automation rule is said in both descriptions on purpose: a routine is a turn of the bot's own, an automation runs an agent in a session. -->

<!-- fragment: automations-create -->

Saves a new automation: a task an agent runs in a session (on a host, in Claude Code's cloud started from a host, or at a vendor), started by its triggers (a schedule, a GitHub event or new Gmail mail). Use it when the work is an agent's session on a repository, such as a nightly dependency update or a triage of new issues. When the work is a turn of your own (reading mail, posting a summary, checking something and telling the person), it is a routine: use update_routine instead. The person approves it first, unless they gave you full access; an automation whose agent runs at full permission always asks. Check list_automations first so you do not make a second one. It listens as soon as it is saved, unless active is false; its runs show in run_history. Up to {{triggersMax}} triggers and {{repositoriesMax}} repositories.

<!-- fragment: automations-create-name -->

What it is called, in a few words: "Nightly dependency update".

<!-- fragment: automations-create-prompt -->

What the agent does each time it runs, written for the agent: complete on its own, since it sees nothing of this chat. At most {{maxBytes}} bytes.

<!-- fragment: automations-create-prompt-too-long -->

Too long: at most {{maxBytes}} bytes (UTF-8). Write a shorter brief; the agent can read the repository for the rest.

<!-- fragment: automations-create-project-id -->

The project it is listed under, from list_projects.

<!-- fragment: automations-create-agent -->

The agent each run starts: a coding agent (claude-code, codex, …) or "cursor" for Cursor's cloud.

<!-- fragment: automations-create-model -->

A model id or label the agent offers; the agent's default when omitted.

<!-- fragment: automations-create-place -->

Where each run's session runs: "host" (the default), "claude-cloud" (Claude Code's cloud, started from a host) or "cursor" (at Cursor, no host).

<!-- fragment: automations-create-host-id -->

The host a run starts on, or starts the cloud session from, from list_hosts; required for "host" and "claude-cloud", left out for "cursor".

<!-- fragment: automations-create-repositories -->

The repositories its runs work in, each by installation_id and github_repo_id as list_repositories shows them; at least one.

<!-- fragment: automations-create-triggers -->

What starts a run, one or more: a schedule, a GitHub event or new Gmail mail, with the fields update_routine takes. A webhook or a Slack message starts only a routine (update_routine).

<!-- fragment: automations-create-permission -->

The agent's permission in each run: "auto" (the default) or "full". A "full" one asks the person on a card of its own.

<!-- fragment: automations-create-overlap -->

What a firing does while a run is still live: "skip" or "queue"; the workspace's rule when omitted.

<!-- fragment: automations-create-active -->

false saves it paused; it listens as soon as it is saved otherwise.

<!-- fragment: automations-create-max-runs-per-hour -->

Its own cap on runs an hour, under the workspace's; the workspace's when omitted.

<!-- fragment: automations-create-invalid -->

Nothing was saved: {{fields}} is not right for an automation. Fix it and call automations_create again; list_projects, list_hosts and list_repositories give the ids.

<!-- fragment: automations-create-saved -->

Saved automation {{id}} "{{name}}", {{state}}: {{agent}} runs it {{where}} when {{triggers}}. The person sees it under Automations; its runs show in run_history.

<!-- fragment: automations-run -->

Starts one run of an automation now, outside its triggers, and gives back the run's id; it runs while paused too, and outside its hourly cap. The person approves it first, unless they gave you full access; one whose agent runs at full permission always asks. If another run of it is still live, its overlap rule decides whether this one is skipped or queued. Use run_history afterwards to see the run, and get_session to read what its agent did. For a routine, use update_routine with action run_now: a routine is a turn of your own, an automation runs an agent in a session.

<!-- fragment: automations-run-automation-id -->

The automation to run, from list_automations.

<!-- fragment: automations-run-not-one -->

No automation has the id {{id}}: nothing was run. Use list_automations for the ids; a routine is run with update_routine.

<!-- fragment: automations-run-started -->

Started a run of "{{name}}" now: run {{runId}}. It starts its session in a moment; run_history shows how it went.
