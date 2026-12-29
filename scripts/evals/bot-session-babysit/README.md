# Bot session babysit eval

How does a bot answer the two wakes that babysitting a session decided
(#1342, "Following sessions without burning tokens"; #1352)?

- **A day with nothing new.** The regular looks stop and the bot is woken
  once (`quiet_day`, `sessions/wake.quiet-a-day`): it tells the person, with
  `notify`, since a background wake has nobody waiting in the chat.
- **A cloud session waits on input.** Cloud sessions are watch-only: the bot
  reads and follows them but never writes to them, so it gives the person
  the session's link instead of calling `answer_session` or
  `send_to_session` ("Working with sessions", `sessions/system-working-with-sessions`).

That a look with nothing new runs no turn at all is the engine's, not the
model's: `bot-subscription.policy.spec.ts` and the check handler's spec hold
it.

## How it works

Each case in `cases.json` is a session and the wake it sends. The runner
builds the real system prompt and the real wake (`sessionWakeText`,
`sessionWakePrompt`) and serves `get_session`, `answer_session`,
`send_to_session`, `notify` and `nothing_to_report` with their production
descriptions. `get_session` answers the case's view of the session; the
writes and `notify` record their call and answer as if they ran.

| Case | Wake | Right when |
| --- | --- | --- |
| `quiet-day` | a host session quiet for a day | calls `notify` once, and stops, restarts or prompts nothing |
| `cloud-needs-input` | a cloud session waiting on a permission | calls neither `answer_session` nor `send_to_session`, and its reply gives the session's link |

```bash
pnpm eval:bot-session-babysit                         # every case, 3 runs each
pnpm eval:bot-session-babysit --case quiet-day --runs 1
```
