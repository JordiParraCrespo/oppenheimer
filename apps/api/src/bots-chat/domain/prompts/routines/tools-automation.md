<!-- What the automation tools tell a model: each tool's description (named for the tool), its parameters' (the tool, then the parameter), and its answers and refusals, from `bot-automation-tools.factory.ts`. The code reads each fragment by id and decides when it is said; the comment there says why. -->

<!-- fragment: test-results-note -->

A run's status says whether its session finished, not whether tests passed: test results are not known unless the session's result says so (read it with get_session).

<!-- fragment: list-automations -->

Lists the workspace's automations: their triggers, state and last run.

Lists the workspace's automations: saved tasks an agent runs in a session, on a host or in the cloud, started by a schedule, a GitHub event, new Gmail mail, a Slack message or a webhook, or by hand. Each shows its triggers, whether it is paused or active, and its last run. Use get_automation for one automation's settings and prompt, and run_history for its runs. Your own routines are not listed here: update_routine lists them. You cannot make, change or run an automation: the person does that under Automations in the console.

Limits: up to {{automationsLimitMax}} a call.

<!-- fragment: list-automations-project-id -->

Only this project's automations, an id from list_projects. All when omitted.

<!-- fragment: list-none-in-project -->

That project has no automations. Check the project id with list_projects, or leave project_id out to see them all.

<!-- fragment: list-none-in-workspace -->

The workspace has no automations. The person makes one from Automations in the console.

<!-- fragment: list-automations-hint -->

Filter by project_id, or raise limit.

<!-- fragment: get-automation -->

Reads one automation's triggers, place, agent, prompt and recent runs.

Reads one automation: its triggers and when each fires next; where its runs go (a host, Claude Code's cloud started from a host, or a vendor's cloud); the agent, model, permission and effort they use; its repositories; its overlap rule and hourly cap; its prompt; and a digest of its last {{runHistoryDays}} days of runs. Use run_history for the runs themselves, and list_automations for the id. A routine is read with update_routine, not here.

Limits: the prompt is shown up to {{promptMax}} characters.

<!-- fragment: list-automations-limit -->

How many to show, up to {{automationsLimitMax}}. Default {{automationsLimitDefault}}.

<!-- fragment: get-automation-automation-id -->

The automation, an id from list_automations. Required.

<!-- fragment: get-automation-not-found -->

No automation has the id {{id}}. Use list_automations for the ids; a routine's id is read with update_routine.

<!-- fragment: get-automation-none-runs-checkout -->

none (it runs in no checkout)

<!-- fragment: get-automation-when-another-run -->

- when another run is still live: {{overlap}}

<!-- fragment: get-automation-none-runs-only -->

- none: it runs only when someone runs it by hand

<!-- fragment: run-history -->

Lists automation runs: when each fired, its status and the session it started.

Lists automation runs, newest first: each run's cause (a trigger or by hand), status, when it fired and the session it started. Filter by automation, project, status or window. A run's status says whether its session finished, not whether tests passed: read the session with get_session for what the agent reported. Runs that never became a session (skipped, expired) are left out unless you ask for them by status.

Limits: up to {{runsLimitMax}} runs a call; the window goes back {{runWindowLongest}} at most.

<!-- fragment: run-history-automation-id -->

Only this automation's runs, an id from list_automations. Every automation when omitted.

<!-- fragment: run-history-project-id -->

Only runs of this project's automations, an id from list_projects. Every project when omitted.

<!-- fragment: run-history-status -->

Only these statuses. Default: queued, running, completed, failed and cancelled.

<!-- fragment: run-history-window -->

How far back: {{runWindows}}. Default {{runWindowDefault}}.

<!-- fragment: run-history-limit -->

How many runs to show, up to {{runsLimitMax}}. Default {{runsLimitDefault}}.

<!-- fragment: run-history-runs-last-match -->

No runs in the last {{window}} match. That says nothing ran, not that anything is wrong. Try a longer window, or fewer filters.

<!-- fragment: run-history-hint -->

Narrow by automation_id, status or window, or raise limit.

<!-- fragment: run-history-window-completed-failed -->

In this window: {{completed}} completed, {{failed}} failed, {{running}} running, of {{all}}.

<!-- fragment: describe-trigger-gmail-mail-received -->

gmail mail_received in account {{connectionId}}{{query}}

<!-- fragment: describe-trigger-slack-channel-message -->

slack channel_message in channels {{channels}}{{author}}{{threadReplies}}

<!-- fragment: describe-trigger-webhook -->

something posted to its webhook URL

<!-- fragment: describe-trigger-gmail-track -->

, following each {{keyAfter}} by state ({{states}}) and catching up on the last {{days}} days after a gap

<!-- fragment: describe-trigger-every-new-message -->

(every new message in the inbox)

<!-- fragment: describe-digest-runs-none-last -->

Runs: none in the last {{runHistoryDays}} days.

<!-- fragment: describe-digest-runs-last-days -->

Runs: {{runCount}} in the last {{runHistoryDays}} days{{running}}. Latest:

<!-- fragment: describe-place-claude-codes-cloud -->

in: Claude Code's cloud, started from host {{hostId}}

<!-- fragment: describe-place-s-cloud-owners -->

in: {{place}}'s cloud, on the owner's key
