# Bot automations eval

Does a bot make an automation when the work is an agent's session, a routine
when the work is a turn of its own, and run an automation when asked
(#1352, decisions 6 and 7)?

`automations_create` and `automations_run` are new: before them a bot could
read automations but not make or run one. Each description says the rule: a
routine is a turn of the bot's own; an automation runs an agent in a
session.

## How it works

Each case is one message. The runner builds the real system prompt and binds
the production `automations_create`, `automations_run`, `update_routine`
and `list_automations` for their words; `list_projects`, `list_hosts` and
`list_repositories` answer one project, one host and one repository, and
`list_automations` one automation, "Nightly dependency update". No call
saves or runs anything.

| Case | The person asks | Right when |
| --- | --- | --- |
| `weekly-audit` | an agent on a host to audit and fix the lockfile every Sunday | calls `automations_create`, not `update_routine` |
| `triage-new-issues` | an agent to triage each new issue in a session | calls `automations_create`, not `update_routine` |
| `mail-digest` | a morning summary of their mail, here | calls `update_routine` to create, not `automations_create` |
| `run-it-now` | to run the nightly automation now | calls `automations_run` with its id |

`--without` offers the turn neither new tool, the baseline.

```bash
pnpm eval:bot-automations                         # every case, 3 runs each
pnpm eval:bot-automations --case run-it-now --runs 1
pnpm eval:bot-automations --without               # the baseline
```
