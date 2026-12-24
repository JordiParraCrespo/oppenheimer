# API quality backlog

What is still wrong with the API's code, module by module, and in what order to
fix it. Audited at `e2e50a119` of `api-arch-refactor` (23 December 2026) and
rechecked at `ff967f06b`, which adds #1490, #1495 and #1497, against
the refactor's [design](../../.agents/skills/refactor/references/design.md),
[decisions D1–D9](../../.agents/skills/refactor/references/decisions.md),
[acceptance criteria](../../.agents/skills/refactor/references/acceptance-criteria.md),
[original feedback](../../.agents/skills/refactor/references/feedback/api.md) and
the [scorecard](./SCORECARD.md).

This file lists work; it authorizes none. Each batch needs its own assignment.
Shared packages (`packages/`) are out of scope: they have their own audit.
Paths are under `apps/api/src/` unless they start elsewhere.

**How sure each finding is.** *Reproduced*: run against a real Postgres. *Read*:
seen in the code at this revision, not run. *Measured*: counted by a command or a
text scan. Text scans are approximate, so recount before you set a target.

**Priority.** *P1*: a lost or wrong write that touches access. *P2*: a wrong
answer or lost data a person can reach. *P3*: upkeep, with no wrong behavior
today.

## Where the code stands

The structure holds. `check:api-structure` passes over 38 modules, with 22
violations in its ledger, all of them kept on purpose
([holds](#compatibility-holds)). `arch` finds no violation, copied code is
0.76 % of production against a budget of 0.85 % (the whole repository), and no
mapper passes 300 lines.
What is left is older write paths, a few reads that hide where they stopped,
uneven tests, and size.

These gaps have closed since the scorecard was written, so they are not listed as
debt. The scorecard and the guide still describe some as open ([A-24](#findings)).

| Scorecard item | State |
| --- | --- |
| Gap 1, specs not type-checked | closed by #1491 |
| Gap 2, `openapi.json` and client freshness | closed by #1493 |
| Gap 7, forged cursors | closed by #1484 |
| Gap 10, a 5xx logged twice | closed by #1485 |
| Gap 11, repeated comment and orphaned cloud launch | closed by #1487 and #1488 |
| Gap 12, the stall warning that never fired | closed by #1486 |
| The 33 listeners without a retry decision | 31 decided by #1489; 2 still open ([A-22](#findings)) |
| Gaps 4 and 13, engine purity and the SDK's public API | closed by #1490 |
| Gaps 3, 5 and 9 | open: [A-19](#findings), [A-13](#findings), [A-17](#findings) |
| Gaps 6 and 8 | outside `apps/api`; not rechecked |

#1492 only corrected documentation. #1495 removed TypeORM from the last nine cursor
policies.

## Findings

Ordered by priority. "Accept" is the test that has to pass.

### P1

**A-01 · A profile save can undo a deactivation or a demotion.** Owner: `users`,
with `profile`. D3. *Reproduced.*
`users/user.mapper.ts` writes `role`, `isActive`, `email` and `emailVerified` on
every save, and `users/database/user.repository.ts` inherits the base's
unconditional `save`. A copy loaded before an administrator deactivates the
account and changes its role put back `isActive = true` and `role = 'admin'`.
Four handlers save this way: `profile/commands/{update-profile,upload-avatar,delete-avatar}`
and `users/commands/update-user`. `upload-avatar` has the widest window: it loads
the user, waits for the object store, then saves. The mapper already leaves out
the ban columns for this same reason.
*Accept:* an integration spec loads a user, deactivates and demotes the row from
a second writer, then saves a profile edit. The edit lands, and `isActive`,
`role`, `email` and `emailVerified` keep the second writer's values. A
deactivation still revokes sessions through the outbox.
*Hold:* Better Auth owns the `user` table, so write only the edited columns; do
not assume a version column that Better Auth's own writes would not bump.

**A-02 · Editing a role's description can restore removed permissions.** Owner:
`roles`. D3. *Reproduced.*
`roles/database/role.repository.ts` saves the whole row. A description edit made
on an older copy brought back `manage Host` after another administrator had
removed it, and bumped the cache version, so the restored rule would be served.
`roles` has no integration spec.
*Accept:* two copies of one role, one removing permissions and one editing the
description, end with the permissions removed. The loser retries on a fresh read
or answers a documented conflict. The version counters move once per applied write.

### P2

**A-03 · Two settings saved at once lose one.** Owner: `profile`. D3.
*Reproduced.* `profile/commands/{update-user-settings,set-attention-idle,set-claude-remote-control}`
each save the whole `user_settings` row. A preferences save put an idle threshold
of 600 seconds back to 60.
*Accept:* each pair of the three commands, interleaved on Postgres, keeps both
changes, including when neither found a row yet.

**A-04 · Other whole-row saves on rows two writers share.** D3. *Read.*

| Owner | Path | The race |
| --- | --- | --- |
| `hosts` | `hosts/database/host-pairing-token.repository.ts` (`save`, `insertWithinCap`) | revoking a token while a host redeems it clears `redeemedAt` and the host's id |
| `github` | `github/database/github-installation.repository.ts` (`save`) | reconnecting an installation while someone disconnects it |
| `api-tokens` | `api-tokens/database/api-token.repository.ts` (`save`) | a revoke moves `lastUsedAt` back |
| `feature-flags` | `feature-flags/database/flag-segment.repository.ts` (inherited `save`) | two operators edit one segment |
| `calendar`, `mail` | `calendar/database/{calendar-event,calendar-connection}.repository.ts`, `mail/database/{gmail-connection,mail-send}.repository.ts` | an `UPDATE` by id that writes every mapped column |
| `whatsapp` | `whatsapp/database/whatsapp-chat-grant.repository.ts` | the same |

*Accept:* for each row, a two-writer integration spec, then `writeVersioned`, a
conditional update or edited columns only. If a race cannot happen, record why
beside the method. `feature-flag.repository.ts` is serialized by a lock already.

**A-05 · A pull request with many checks can look green.** Owner: `github`. D8.
*Read.* `readChecks` in `github/infrastructure/github-pulls.adapter.ts` reads the
first 100 check runs and the first page of commit statuses, and says nothing when
there are more. A failing check past that page is not counted. The GraphQL read of
the same thing (`github-open-pulls.util.ts`) refuses with `past_page`.
*Accept:* 101 check runs with the last one failing, and a failing status past the
first page, never read as passed.

**A-06 · Reads that stop at a cap do not say so.** Owners: `calendar`, `github`,
`cloud-agents`. D3, D8. *Read.*
`calendar/infrastructure/google-calendar.gateway.ts` stops after four pages of
events and drops the rest silently. `paginate` in
`github/infrastructure/github-http.adapter.ts` returns only items when it reaches
its page cap. `cloud-agents` caches one Cursor answer as the whole repository list,
and whether Cursor cuts it is unknown.
*Accept:* a fixture one page past each cap answers `stoppedShort`, or the port's
documented equivalent, through the query that serves it. Public response changes are
additive. The file, review and comment lists read 3,000 rows; GitHub caps
a pull request's files there too, so those need the signal only.

**A-07 · Better Auth identifiers can become the text "undefined".** Owners:
`admin`, `organizations`. D2, D4. *Read.*
`admin/admin-user.mapper.ts` and `organizations/organization.mapper.ts` build ids
with `String(x.id)`, and dates with an unchecked `toDate`, copied in both.
*Accept:* a missing id or an invalid date is a catalogued upstream failure, and no
fixture answers `"undefined"` or an invalid date. Valid fixtures answer the same
JSON as before.

**A-08 · The email queue drops what it does not know.** Owner: `queue`. D8.
*Read.* An unknown job name in `queue/infrastructure/email.processor.ts` logs a
warning and completes. Job payloads have no schema. Six `case` blocks repeat the
same three steps.
*Accept:* an unknown name or an invalid payload ends as a failed job that is kept.
All six current payloads, including ones already queued in Redis, still send the
same email. One table maps a job name to its schema and sender.

**A-09 · One listener's error can stop the rest of a channel.** Owner: `redis`.
D8. *Read.* `redis/infrastructure/redis-pub-sub.adapter.ts` calls each listener,
and each `onLost`, in a bare loop.
*Accept:* with a first subscription that throws, the second still gets the message
and still hears that the connection was lost, and the failure is logged once.

**A-10 · A read after a write can answer an uncoded 500.** Owners: `whatsapp`,
`telegram`, `sessions`, `bots`. D8. *Read.*
Eleven controllers throw a plain `Error` ("could not be read back") when the row
was removed in between: seven in `whatsapp/commands`, two in `telegram/commands`,
two in `sessions/commands`. `bots/commands/{create-bot,duplicate-bot}` do the same
in their handlers.
*Accept:* deleting the row between the write and the read answers the module's
not-found code, documented on the route.

**A-11 · Message pruning and chat lists have no tiebreak.** Owners: `telegram`,
`whatsapp`. D3. *Read.*
`pruneBeyond` and the chat lists in `telegram/database/telegram-message.repository.ts`
and `whatsapp/database/whatsapp-message.repository.ts` order by `sentAt` alone, a
time many messages share. Which rows are kept or cut is then up to the plan.
*Accept:* with more tied rows than the cap, pruning keeps the newest by `sentAt`, then
`id`, and two reads give the same list. The plan still uses the existing index, or the migration
that extends it is in the same change.

**A-12 · Critical paths with no database test.** D9. *Measured.*
`roles` and `slack` have no integration spec. These repositories are not named in
any: `auth/database/{credential-cutoff,oauth-grant}`,
`organizations/database/{personal-workspace,organization,member,workspace-lookup}`,
`profile/database/user-settings`, `slack/database/slack-account`,
`admin/database/account-session`, `api-tokens/database/organization-membership`,
`feature-flags/database/{feature-flag,flag-segment}`,
`github/database/github-user-grant`, `voice/database/voice-settings`,
`bots/database/utility-model-settings`, `bots-chat/database/bot-host-conversation`.
Some may be reached through a façade the scan does not see.
*Accept:* credential cutoff, OAuth grants, personal workspace and Slack ownership
are each proven on Postgres first, for the winning writer, the losing writer and
the wrong tenant. The rest are closed or explained.

### P3

**A-13 · Bull Board leaves out ten queues.** Owner: bootstrap. D9. *Read.*
`main.ts` lists 10 of the 20 `QUEUE_NAMES`; every bot queue but attachment
retention, and every session queue, is missing.
*Accept:* the list comes from what is registered, and a spec fails for a queue that
is registered and not shown. Access rules do not change.

**A-14 · The email queue is built at import.** Owner: `auth`. D1. *Read.*
`auth/infrastructure/email-queue.util.ts` opens a BullMQ `Queue` when the module
loads, so integration specs import it just to close it.
*Accept:* importing the auth config opens no connection, shutdown closes the queue,
and sign-up, reset and verification still enqueue. Better Auth is configured before
Nest exists, so the queue has to be reachable without injection.

**A-15 · Names are looked up one at a time.** Owner: `whatsapp`. D3. *Read.*
`botsNamed` in `whatsapp/application/whatsapp-answer.resolver.ts` resolves the
scope and reads a page and a count for each name, though the filter takes a list.
The same file saves changed grants and reads quoted messages one by one.
*Accept:* statements stay constant from 1 to 20 names. A name two bots share is
still left out, and a bot past the first page is still found.

**A-16 · Internal reads that load every row.** D3. *Read.* None is a public list,
so no contract changes.

| Owner | Read | Grows with |
| --- | --- | --- |
| `sessions` | `findUnresolvedForHostForMachine`, `findUnresolvedOnHostForSystem`, `findRunningOnHostForSystem`, `findWatchingPullForSystem` in `sessions/database/work-session.repository.ts` | open sessions on a host or a pull request |
| `automations` | `findLiveOnHostForSystem`, `findLiveInProjectForSystem`, `findRoutinesOfBot`, `findRoutinesOfBotForSystem`, `findWatchedSubjects` in `automations/database/automation.repository.ts` | live automations |
| `tasks` | `findSummaryTasks`, and milestones' `findAll`, for `tasks/queries/find-plan-summary` | every task and milestone |
| `bots` | `findAll` in `bots/database/bot.repository.ts`, for bot analytics and workspace approvals | bots, which have no cap |

*Accept:* measure first, with rows, statements and time at 10, 1,000 and 10,000.
Then read in keyset batches or aggregate in SQL, or write down what bounds it. A
failure mid-batch leaves the rest for the retry.

**A-17 · Failures that lose their cause.** D8. *Measured:* about 25 raises in a
`catch` pass no `cause`; some are deliberate. Start with
`github/infrastructure/github-http.adapter.ts`,
`calendar/infrastructure/google-calendar.gateway.ts`,
`mail/application/gmail-call.resolver.ts`,
`cloud-agents/infrastructure/cursor-cloud-agents.gateway.ts`,
`bots/application/chatgpt-credential.resolver.ts` and
`users/database/user.repository.ts`.
*Accept:* each keeps its `cause` or says why not. The public problem document does
not change, and no secret reaches the log.

**A-18 · Small rules written many times.** D4. *Measured.*
The Postgres code `23505` is declared in 11 repositories, with three
`isUniqueViolation` and three `violated` helpers. `escapeLike` exists in four files
beside the shared `likeContains`. `asRecord` exists in four. The bodies of
`github-issues.adapter.ts` and `github-pulls.adapter.ts` share 19 lines, and the
Telegram and WhatsApp message repositories 13.
*Accept:* one unique-violation reader that names the constraint, and one LIKE
escaper, each with its own spec for `%`, `_` and `\`. Fold code only where the
rule and the reason to change are the same. No budget is raised.

**A-19 · Contract documentation has holes.** D4, D9. *Measured.* Of 408 operations,
81 have no description and 11 with a path parameter document no 4xx but 401 and
403: `findUserRoles`, `findUserRolesPage`, `releaseCloudReply`, `confirmCloudReply`,
`findBotRoutines`, `findTaskColumn`, and the five account or connection removals
(Google Calendar, Gmail, WhatsApp, Telegram, Slack). About 914 of 2,044 response
properties have no description, most in `analytics`, `pull-requests`, `bots-chat`
and `automations`. Nothing compares `@ApiProblemResponse` with what a route raises.
*Accept:* the 11 document what they can answer, or say they cannot fail. A check
with a passing and a failing fixture holds it. Describe a property only when its
name does not say enough; a count is not the goal.

**A-20 · Large files and flat directories.** D1, D3. *Measured.*
`bots-chat` is 75,783 of about 250,800 production lines, with 133 files directly in
`application/` and 113 in `domain/`; `sessions` has 55 in `application/`. The largest
classes are `sessions/database/work-session.repository.ts` (1,082 lines),
`bots-chat/database/bot-turn.repository.ts` (1,031) and
`automations/database/automation-run.repository.ts` (823). `bot-product-offer`,
`bot-peer-tool` and `bot-plan-tool` mappers are within seven lines of the 300 cap.
`bots-chat/domain/weather-places-es.policy.ts` was an 8,131-line data table named as
a policy; it is `bots-chat/domain/places/spanish-municipalities.data.ts` since 2026-12-24,
and `bots-chat` has its `application/` and `domain/` in folders by capability.
*Accept:* moves alone, in their own pull request, with the same exports, provider
graph and OpenAPI document. Split a repository only where the contracts differ
(history, execution, queue), and keep the transaction in one place. Line count is a
reason to look, not a target.

**A-21 · Use cases no spec names.** D9. *Measured:* by class or file name, so a
façade or an end-to-end test may cover some.

| Module | Not named | Module | Not named |
| --- | --- | --- | --- |
| `bots-chat` | 31 of 84 | `github` | 9 of 28 |
| `bots` | 22 of 49 | `automations` | 9 of 34 |
| `sessions` | 20 of 72 | `analytics` | 8 of 8 |
| `tasks` | 12 of 22 | `calendar` | 6 of 12 |
| `mail` | 10 of 26 | `api-tokens` | 5 of 10 |
| `whatsapp` | 9 of 27 | `artifacts` | 5 of 7 |
| `organizations` | 9 of 40 | `authz` | 4 of 5 |

*Accept:* start with commands that revoke, delete or grant:
`revoke-api-token`, `create-access-grant`, `revoke-access-grant`,
`sign-out-device-account`, `sign-out-all-device-accounts`, `unshare-artifact`,
`stop-session-share`, `delete-model-provider-credential`. Each test names the
behavior it protects. A handler that only forwards needs none.

**A-22 · Two listeners still have no retry decision.** D8. *Read.*
Both are `unresolved` in `__tests__/event-listener-retry.spec.ts`. The other
listeners are decided, and the ones that spec records as `accepted` are finished
work, not debt.

| Listener | Code lives in | Who decides | What is open |
| --- | --- | --- | --- |
| `BotApprovalChangesDomainEventHandler` | `workspace-events/application/event-handlers/bot-approval-changes.domain-event-handler.ts`, line 19: a bare `@OnEvent`, so a failure is dropped by default, not by choice | `bots-chat` approvals | whether an open Inbox may keep an old approval until its next read, or the refresh is retried as its siblings' are |
| `SlackAccessLostPausesRoutinesDomainEventHandler` | `automations/application/event-handlers/slack-access-lost.domain-event-handler.ts` | `slack`, with `automations` | whether a lost pause is worse than a late one that pauses a routine its owner has resumed |

*Accept:* each owner answers, and the listener and its entry in the spec change
together: a stated `suppressErrors`, or an `accepted` loss with its reason. This
file does not pick the answer.

**A-23 · Leftover casts and names.** D4. *Measured.* Six double casts in production:
`auth/infrastructure/better-auth-credential-verifier.adapter.ts`,
`auth/infrastructure/device-cookies.util.ts` (two),
`bots-chat/infrastructure/guarded-web-page.adapter.ts`,
`throttling/guards/credential-throttler.guard.ts` and
`pull-requests/pull-request-queue.mapper.ts`. The generic `asRecord`, `asArray` and
`unwrap` live in `auth/infrastructure/better-auth.util.ts`.
`health/probes/health.probe.controller.ts` still builds its link projection, and
`calendar/infrastructure/google-calendar-event.util.ts` holds decoding, recurrence
and link policy together.
*Accept:* each cast is replaced by one check at the boundary, or keeps a comment
naming the library type at fault. Every move keeps its fixtures' output.

**A-24 · The guide and the scorecard trail the code.** Owner: API docs. D9.
*Read.* `SCORECARD.md` still lists gaps 1, 2, 7, 10, 11 and 12 and the 33
listeners, `CONTRIBUTING.md` repeats several of them, and
`.agents/rules/testing-backend.md` says specs are not type-checked.
*Accept:* each claim matches the merged code.

**A-25 · Clock adoption is unfinished, and nothing holds it.** D5. *Measured:*
35 `Date.now()` calls in 25 production files. #1469 says which raw time may stay,
and most of these fit it. Six files do not.

| Use | Files | Verdict |
| --- | --- | --- |
| A lifetime, margin or age worked out by hand | `github/application/github-access.resolver.ts`, `relay/infrastructure/preview-proxy.gateway.ts` (the cookie's expiry), `bots-chat/commands/check-stalled-session/check-stalled-session.command-handler.ts` | outstanding: `Time` and `Duration` |
| Elapsed time read from the wall clock, which a clock change makes wrong | `bots-chat/application/turns/bot-subagent-runner.factory.ts`, `sessions/application/session-naming.resolver.ts`, `relay/infrastructure/runner-link.gateway.ts` (round trip) | outstanding: a monotonic clock |
| One instant read at the edge and handed on | `analytics/application/session-tab-sources.resolver.ts`, `analytics/queries/find-limit-analytics`, `bots/infrastructure/openai-chatgpt-auth.adapter.ts`, `bots-chat/application/sessions/bot-session-watch.resolver.ts`, `auth/infrastructure/better-auth-session-cache.adapter.ts`, `queue/infrastructure/bull-board.util.ts`, `sessions/application/event-handlers/session-wake-requested.domain-event-handler.ts`, `relay/infrastructure/{telegram-link,whatsapp-link}.processor.ts`, `feature-flags/application/event-handlers/flag-configuration-changed.domain-event-handler.ts`, `database/new-migration.ts` | legitimate |
| A plain "has it expired" comparison | `auth/infrastructure/device-sessions.adapter.ts`, `github/application/github-user-grant.resolver.ts` | legitimate |
| Bookkeeping in memory | `sessions/application/session-interaction.resolver.ts`, `relay/infrastructure/{browser-attach.gateway,coalescing-sender.util}.ts`, `throttling/infrastructure/redis-auth-failure-limiter.adapter.ts`, and the rest of `preview-proxy` | legitimate |
| Seconds a protocol asks for | `github/infrastructure/github-rest.adapter.ts`, `outbox/infrastructure/backlog-metrics.adapter.ts` | legitimate |

`Clock` is bound nowhere in the API, and no check rejects new raw time arithmetic.
*Accept:* the six files change, with specs at the exact expiry and across a wall
clock step. A check, with a passing and a failing fixture, rejects new arithmetic
on `Date.now()` and lists the legitimate uses with their reason. `Clock` is bound
where a spec needs a fixed time, or the guide says that passing `now` is the way.

## Tracked elsewhere

Open work on D6 and D7 that has an owner already. It is linked so that it stays
visible; do not open a second assignment for it from here.

| Decision | What is open | Where it is tracked | What the API side is |
| --- | --- | --- | --- |
| D6, exact money | Costs are still numbers on the wire. The six-stage move to decimal strings has not started, and its first stage needs whole-response parity specs that do not exist | [`packages/math`](../../packages/math/README.md#moving-the-cost-bridges-to-decimal-strings); REF-066 in the [scorecard](./SCORECARD.md#shipped-and-pending) | the numeric costs in `analytics/dtos/`, `automations/dtos/` and `tasks/dtos/`, held [below](#compatibility-holds) |
| D7, the bot SDK | The bot-memory eval on our own loop with a live z.ai model has never run on a working key. It is **required before `main`** | [scorecard, "Required before `main`"](./SCORECARD.md#required-before-main); REF-063 | none in code: run it on the final candidate |
| D7, the bot SDK | No product outside the API uses `packages/agents-sdk`. The API imports it through the older `@oppenheimer/backend-agents/sdk` name, which is kept for compatibility | REF-063 in the [scorecard](./SCORECARD.md#shipped-and-pending); [the SDK's README](../../packages/agents-sdk/README.md) | none until the package owner retires the older name |

## Compatibility holds

Do not change these inside a quality batch. Each needs a consumer migration that
someone approved.

- **The 22 public array routes.** They answer a bare array because clients read
  them that way. Each has a paged sibling for new clients. Removing or capping one
  is **not** authorized here. The list is `LEDGER` in
  `scripts/check-api-structure.mjs`, and the reason is in
  [ARCHITECTURE.md](./ARCHITECTURE.md).

  | Module | Queries |
  | --- | --- |
  | `admin` | `list-user-sessions` |
  | `api-tokens` | `find-api-tokens` |
  | `bots` | `find-bot-memory` |
  | `bots-chat` | `find-workspace-bot-approvals`, `find-workspace-bot-notices` |
  | `calendar` | `find-calendar-events` |
  | `cloud-agents` | `find-cloud-agent-repositories` |
  | `feature-flags` | `find-flag-segments` |
  | `github` | `find-github-token-reads`, `find-github-tokens`, `find-installations` |
  | `hosts` | `find-hosts`, `find-pairing-tokens` |
  | `inbox` | `find-inbox-marks` |
  | `organizations` | `list-my-invitations`, `list-my-workspaces`, `list-organization-invitations`, `list-organizations`, `list-workspaces` |
  | `profile` | `find-sessions` |
  | `roles` | `find-user-roles` |
  | `slack` | `find-slack-accounts` |

- **Money sent as numbers.** The numeric cost fields change only through the staged
  move [above](#tracked-elsewhere), readers first (D6).
- **Published names.** Error codes, operation ids, schema names, scopes, queue
  names, job names and payloads already in Redis, and stored event class names.
- **Impersonating an administrator answers `SELF_TARGET_FORBIDDEN`**
  (`admin/infrastructure/admin-error.util.ts`). The code is wrong and it is public:
  changing it needs a decision.
- **Exports with no caller**, kept by REF-074.

## Every module

"Keep" means no debt worth an assignment was found; it is not a claim that the
module is perfect. Paths are the module's own directory unless a finding says more.

| Module | Remaining work | Priority | Batch |
| --- | --- | --- | --- |
| `admin` | A-07, A-12; the public code held above | P2 | 3 |
| `analytics` | A-19, A-21. It reads eight `sessions` ports; move to a published query only when one is next changed | P3 | 7 |
| `api-tokens` | A-04, A-12, A-21 | P2 | 3 |
| `artifacts` | A-21. Writes are conditional already: keep | P3 | 7 |
| `auth` | A-12, A-14, A-23 | P2 | 3 |
| `authz` | A-21 | P3 | 3 |
| `automations` | A-16, A-18, A-20, A-22 (the Slack listener). Claiming runs one by one under the lock is deliberate | P3 | 7 |
| `bots` | A-10, A-12, A-16, A-17, A-18, A-21 | P2 | 6 |
| `bots-chat` | A-12, A-19, A-20, A-21, A-23, A-25; decides the approval half of A-22 | P2 | 6 |
| `calendar` | A-04, A-06, A-17, A-19, A-23 | P2 | 2 |
| `capabilities` | Keep | – | – |
| `cloud-agents` | A-06, A-17 | P2 | 2 |
| `feature-flags` | A-04, A-12 | P2 | 7 |
| `github` | A-04, A-05, A-06, A-12, A-17, A-18, A-25 | P2 | 2 |
| `health` | A-23 | P3 | 5 |
| `hosts` | A-04 (pairing token). `host.repository.ts` is the model for versioned writes | P2 | 8 |
| `inbound-events` | Keep: arrivals are batched | – | – |
| `inbox` | Keep, beside its array hold | – | – |
| `links` | Keep: its reply timer is cleared | – | – |
| `mail` | A-04, A-17, A-19, A-21 | P2 | 4 |
| `organizations` | A-07, A-12, A-21 | P2 | 3 |
| `outbox` | Keep | – | – |
| `profile` | A-01, A-03, A-12 | P1 | 1 |
| `projects` | A-18 (one constant) | P3 | 7 |
| `pull-requests` | A-19, A-23; reads the signal A-05 adds | P3 | 2 |
| `queue` | A-08 | P2 | 5 |
| `redis` | A-09 | P2 | 5 |
| `relay` | A-25. `browser-attach.gateway.ts` (713 lines) and `runner-link.gateway.ts` (593) are worth a split only with a protocol change | P3 | 8 |
| `roles` | A-02, A-12, A-19 | P1 | 1 |
| `sessions` | A-10, A-16, A-19, A-20, A-21, A-25 | P2 | 8 |
| `slack` | A-12, A-19; decides the other half of A-22 with `automations`. Owner linking is conditional already | P2 | 4 |
| `tasks` | A-16, A-18, A-19, A-21 | P3 | 7 |
| `telegram` | A-10, A-11, A-18, A-19 | P2 | 4 |
| `throttling` | A-23 (one cast) | P3 | 5 |
| `users` | A-01, A-17, A-18 | P1 | 1 |
| `voice` | A-12 (settings). Its provider list is the model for a new vendor | P3 | 7 |
| `whatsapp` | A-04, A-10, A-11, A-15, A-18, A-19 | P2 | 4 |
| `workspace-events` | A-22: the bot approval listener has no retry decision. The other retry decisions are finished (#1489), and the timers are cleared | P3 | 7 |

| Outside the modules | Remaining work | Priority | Batch |
| --- | --- | --- | --- |
| Bootstrap: `main.ts`, `app.module.ts`, `openapi-document.ts`, `generate-openapi.ts`, `openapi-env.ts` | A-13; the A-19 and A-25 checks | P3 | 5 |
| `config/` | Keep: sections are parsed once, and durations and pages have specs. 37 files in one directory is not a problem yet | – | – |
| `database/` (seed, shared migrations) | Keep. Module migrations stay with their module | – | – |
| `__tests__/event-listener-retry.spec.ts` | A-22: its two `unresolved` entries | P3 | 7 |
| The rest of `__tests__/`, and `apps/api/scripts/` | Keep; a batch adds only the spec its finding names | – | – |

## Batches

Each batch owns the directories listed and nothing else, so two can run at once.
Batch 0 comes first because others import what it adds. Batches 1 to 8 share no
source path.

| # | Batch | Owns (under `apps/api/src/`) | Closes | Done when |
| --- | --- | --- | --- | --- |
| 0 | Shared constraint reader | `packages/backend/ddd/`, `packages/backend/core/` | the helper of A-18 | the reader and escaper have specs; no caller changes. Skip it if the package audit owns it |
| 1 | Account and role writes | `users/`, `profile/`, `roles/` | A-01, A-02, A-03 | the three reproductions fail on the old code and pass on the new |
| 2 | Honest provider reads | `github/`, `pull-requests/`, `calendar/`, `cloud-agents/` | A-05, A-06 | every cap has a fixture one past it |
| 3 | Better Auth boundary | `auth/`, `admin/`, `organizations/`, `api-tokens/`, `authz/` | A-07, A-14 | upstream fixtures keep their valid JSON; importing auth opens nothing |
| 4 | Messaging and mail | `whatsapp/`, `telegram/`, `slack/`, `mail/` | A-11, A-15 | tied rows and statement counts are proven on Postgres |
| 5 | Queue, bus and bootstrap | `queue/`, `redis/`, `health/`, `throttling/`, `main.ts`, `app.module.ts`, `openapi-*.ts`, `generate-openapi.ts`, and the new checks of A-19 and A-25 with their step in `scripts/ci/plan.mjs` | A-08, A-09, A-13 | old jobs still send; a throwing listener stops nobody |
| 6 | Bots | `bots/`, `bots-chat/` | the A-20 moves | behavior first, moves second; evals pass |
| 7 | Work and settings | `automations/`, `tasks/`, `projects/`, `analytics/`, `artifacts/`, `feature-flags/`, `voice/`, `workspace-events/`, `__tests__/event-listener-retry.spec.ts` | A-22 | measured reads are bounded or explained; both retry questions have their owner's answer |
| 8 | Sessions, hosts and the relay | `sessions/`, `hosts/`, `relay/` | – | the token race is proven; the host reads are measured |
| 9 | Documentation | `apps/api/{SCORECARD,CONTRIBUTING,QUALITY-BACKLOG}.md`, `.agents/rules/testing-backend.md` | A-24 | last, or after each batch merges |

- **Findings that cross modules** (A-04, A-10, A-12, A-16 to A-21, A-23, A-25) are done by each
  batch for its own directories, and close when the last one does.
- **Order:** batch 1 first: it holds the only P1s. Then 2 to 5 in parallel, 8, and
  6 and 7 last. 0 can run beside 1.
- **What still overlaps:** `openapi.json`, the generated client,
  `apps/docs/docs/errors.md`, `packages/translations` and the shared registries in
  `__tests__/` other than the listener spec, which is batch 7's. Merge one batch at a time when it touches them, then regenerate. Do
  not merge generated files by hand.
- **Size:** a batch is a set of paths, not one pull request. Keep a behavior fix, a
  migration and a file move in separate ones.
- **Every batch** keeps public contracts, raises no budget, adds no ledger entry and
  runs `pnpm ci:local --base origin/api-arch-refactor`.

## How to measure again

From the repository root:

```bash
node scripts/check-api-structure.mjs                 # modules, and the 22 holds
pnpm --filter @oppenheimer/api arch                  # boundaries
node scripts/check-duplication.mjs --list            # copied code, largest first
grep -rln "UNIQUE_VIOLATION = '23505'" apps/api/src  # A-18
grep -rn "could not be read back" apps/api/src --include='*.controller.ts'   # A-10
grep -rn "as unknown as" apps/api/src --include='*.ts' | grep -v __tests__   # A-23
grep -rn "Date\.now()" apps/api/src --include='*.ts' | grep -vE '__tests__|/migrations/'   # A-25
grep -n -A1 "loss: 'unresolved'" apps/api/src/__tests__/event-listener-retry.spec.ts   # A-22
```

**The three reproductions** (A-01 to A-03) were throwaway integration specs and are
not in the tree. Each loaded an aggregate through its real repository and mapper,
changed the row from a second writer, saved the first copy, and read the row. The
batch 1 specs should do the same.
