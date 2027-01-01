# API quality backlog

What is still wrong with the API's code, and what was fixed. It was audited at
`e2e50a119` of `api-arch-refactor` (23 December 2026), worked through in the
pull requests below, reviewed again at `e0c89a3c` and rechecked at `45bc04b3`
(24 December 2026). The measured numbers are in the [scorecard](./SCORECARD.md).

This file lists work; it authorizes none. Shared packages (`packages/`) are out
of scope. Paths are under `apps/api/src/` unless they start elsewhere.

**How sure each finding is.** *Read*: seen in the code, not run. *Measured*:
counted by a command or a text scan, which is approximate. *Reported*: written
down by whoever did the work beside it, and not rechecked here.

**Priority.** *P1*: a lost or wrong write that touches access; none is open.
*P2*: a wrong answer or lost data a person can reach. *P3*: upkeep, with no wrong
behavior today, or a wrong answer that is rare and recoverable.

The structure holds: `check:api-structure` passes over 45 modules, with 22
violations in its ledger, all kept on purpose ([holds](#compatibility-holds)).

## Open findings

### From the audit

**A-20 · Large files.** P3, open by choice. *Measured.*
`sessions/database/work-session.repository.ts` (1,112 lines),
`bots-chat/database/bot-turn.repository.ts` (1,029) and
`automations/database/automation-run.repository.ts` (823) are long and clear, and
splitting them would spread one transaction over several files. The modules with a
crowded `application/` or `domain/` (`bots-chat`, `sessions`, `hosts`, `github`,
`voice`, `automations`, `bots`) sort it in folders by capability; `database/` and
`infrastructure/` stay flat, 63 files in `bots-chat/database`, whose parts are moving to `modules/`, `places`, `web`, `mail` and `work` so far. Three mappers in `bots-chat`
(`bot-product-offer`, `bot-peer-tool`, `bot-plan-tool`) are within seven lines of
the 300 cap.
*Accept:* moves alone, in their own pull request, with the same exports, provider
graph and OpenAPI document. Line count is a reason to look, not a target.

### Found since

| Id | What is wrong | Where | Priority, how sure |
| --- | --- | --- | --- |
| B-09 | A repository past the thousand a GitHub token's check keeps is still treated as one the token does not open: its stored pull requests are cleared. The API now says the list was cut short; asking GitHub for that one repository, as an installation's listing does, is what is left | `github/application/pull-requests/pull-request-directory.resolver.ts` | P3, read |
| B-12 | A new organization gets two workspaces: the provider's own, because `teams.defaultTeam` is not switched off, and then General | `auth/infrastructure/better-auth.config.ts` | P3, run |
| B-13 | The unpaged list of an organization's invitations reads 100 of any status and then keeps the pending ones, so some can go missing | `organizations/infrastructure/invitation-auth.gateway.ts` | P2, read |
| B-14 | `GET /admin/users` takes any `limit`: `listUsersQuerySchema` and its maximum of 100 are not applied. Reading the query with it refuses what the route takes today | `admin/queries/list-users/list-users.http.controller.ts` | P3, run |
| B-15 | Banning without an end an account whose ban is timed keeps the old end | `admin/infrastructure/admin-auth.gateway.ts` | P2, run |
| B-16 | Nothing over HTTP deactivates an account: `updateUserSchema` has no `isActive`, so `PATCH /users/{id}` answers 200 and drops it, and the code that ends a deactivated account's sessions is never reached | `users/commands/update-user/update-user.http.controller.ts` | P2, run |
| B-17 | A plain member cannot leave an organization: the route asks for `read Member`, which that role does not hold | `organizations/commands/leave-organization/leave-organization.http.controller.ts` | P3, run |
| B-18 | An account cannot be deleted (`USER_004`, nothing erased) while a workspace somebody else owns has a session they started or that ran on a host of theirs, or a GitHub installation they connected: nothing hands those rows to the owner who stays, and short of deleting that workspace no route removes them | `users/application/account-erasure.port.ts` | P3, run |
| B-19 | An owner whose member role is stored as a list (`owner,admin`) is not counted as one by `ownedBy` or `ownedOnlyBy`, so deleting their account leaves the workspace with no members, or is refused with `USER_004` when it has a session of theirs | `organizations/database/workspace-lookup.repository.ts` | P3, run |
| B-27 | `sessionGroup` says `working` for a session stopped while its agent worked, where `isSessionMoving` says that it is not moving: the last observation outlives the process. Fixing it changes what clients show, so the owner decides | `sessions/domain/session-group.policy.ts`, `sessions/domain/activity/session-unattended.policy.ts` | P2, read |
| B-28 | A session that failed is called `live`: only a stop is looked at, so a guest's page says Running. Fixing it changes what clients show, so the owner decides | `sessions/application/session-lookup.resolver.ts`, `sessions/modules/sharing/dtos/session-share-response.mapper.ts` | P2, read |
| B-29 | Three scopes let a credential do more than their descriptions say: `bots:write` (decide approvals, manage provider keys, change voice), `hosts:write` (update a runner, wipe a machine as it is unpaired) and `sessions:write` (send prompts, answer decisions, share, open previews). It changes the consent screen, so the owner decides | `packages/shared/src/scopes/bots.scopes.ts`, `hosts.scopes.ts`, `sessions.scopes.ts` | P2, read |
| B-30 | `runState` draws a run status this build does not know as completed, so a client older than the API shows a check on a run that may have failed. Fixing it changes a screen, so the owner decides | `packages/frontend/consumer/src/modules/automations/automation-words.ts` | P3, read |
| B-31 | Of the calls Slack refuses for the app's token or a missing scope, only an answer or a reaction the bot chose marks the app revoked, so an urgent notice it refuses is lost while the bot's settings say connected. Marking it here too changes what settings show, so the owner decides | `slack/commands/notify-slack-owner/notify-slack-owner.command-handler.ts` | P2, read |
| B-32 | `no_permission` counts as a dead token, so an answer it refuses marks the app revoked. Slack's page for `chat.postMessage` says that it can mean that the app is not in that conversation. Reading it otherwise changes what settings show, so the owner decides | `slack/infrastructure/slack-web-api.gateway.ts`, `slack/domain/slack-refusal.policy.ts` | P2, read |
| B-34 | Once a sealing key is replaced, the console does not say what stopped opening: a model key still reads "Used now", a Slack app "connected", a GitHub token `usable` and named as the one that reads a repository, a routine pauses with "has no key", a routine that watches a Slack channel stays on and never runs (each event is refused with `SLACK_001`), and the texts of `GITHUB_018` and `SLACK_001` do not say to add it again. The API could say which stored secrets it can open. It changes screens, so the owner decides | `bots/application/model-access/model-provider.resolver.ts`, `packages/api-contracts/src/slack/`, `packages/api-contracts/src/github/`, `packages/translations` | P2, read |
| B-35 | The reviewer of an owner's rules judges a call it sees only part of: the input is JSON cut at 4,000 characters and nothing says so. An ASK rule on something past the cut is missed and the call runs without a card; an ALLOW rule matches the visible part and lets the rest through. The input and the summary also go between `<action>` tags without `neutraliseTags`. As `bot-auto-review.policy.ts` does: cut with `cut`, neutralise, never run a cut input on an ALLOW, and ask when an ASK rule stands. It needs an eval case first | `bots-chat/domain/approvals/bot-rule-review.policy.ts` | P1, read |
| B-36 | The console types limits the API holds in constants: "within ten minutes" of the Slack, Telegram and WhatsApp owner links, "five minutes" of a webhook's signature. Move one and a screen says the old one. As `{{minutes}}` they read "10" for "ten", which changes a screen, so the owner decides | `packages/translations/*/{bots,settings}.json` | P3, read |
| B-37 | `start_review_session` works out its host by itself (`host_id`, else the bot's home host) and does not check that it is the owner's, as `BotHostTargetResolver.usable` does for the other tools. A made-up `host_id` gets an approval card and is refused only after the owner approves. Use the resolver in `normalize`, `run` and `summarize`; the refusal a bot reads changes, so an eval first | `bots-chat/modules/work/application/github/bot-pull-request-tools.factory.ts` | P2, read |
| B-38 | `mayActOnLoop` does not look at when the person last spoke, as `mayActOnGoal` does with `toldAt`: a person who steers a turn older than the loop with "end the loop" is told by the bot that it has none. It needs the time of that message, as `findCaller` reads it for a goal; what a bot answers changes, so an eval first | `bots-chat/domain/follow-ups/bot-loop.policy.ts`, `bots-chat/application/follow-ups/bot-loop-tools.factory.ts` | P3, read |
| B-39 | Nothing refuses a session on a host with under 2 GiB free: the runner's `DiskFloor` only reports it (`runner doctor`, `runner status`, the boot log) and the API defers automation runs alone, at 5 GiB. Refusing one changes what a person can start, so the owner decides | `apps/runner/internal/host/domain/facts.go`, `hosts/domain/host.entity.ts` | P2, read |
| B-41 | `offsetInstantSchema` takes an offset no clock has (`+99:99`), which `new Date` reads as no date: marking the inbox with one is likely a 500 rather than a 400 | `packages/shared/src/schemas/scalars.ts` | P3, schema run, route read |
| B-42 | A request's schema counts a character outside the basic plane (an emoji) once, the entities and the columns' limits twice, so a text of emoji near its limit passes the schema and is refused by the entity as `GENERIC.ARGUMENT_INVALID`, with no field named. The reference says so on each route; counting alike would be better | the request schemas of `packages/shared/src/schemas/`, `bots`, `tasks`, `calendar`, `inbox`, `mail` entities | P3, schema run |
| B-43 | `duplicateAutomation` cuts the copy’s name with a bare `slice`, so an emoji across the limit is halved; the cut that keeps it whole, `startOf`, lives in Bots Chat | `automations/commands/duplicate-automation` | P3, wave 4 review |

## Closed

| Finding | Closed by |
| --- | --- |
| A-01, A-02, A-03 · Account, role and settings edits undid each other | #1501 |
| A-04 · Other whole-row saves on rows two writers share | #1535 (API tokens), #1542 (pairing tokens), #1544 (WhatsApp), #1545 (GitHub, calendar, mail), #1547 (flag segments) |
| A-05 · A pull request with many checks could look green | #1500 |
| A-06 · Reads that stopped at a cap did not say so | #1545 |
| A-07 · Better Auth ids could become the text "undefined" | #1504 |
| A-08 · The email queue dropped what it did not know | #1503 |
| A-09 · One listener's error could stop the rest of a channel | #1502 |
| A-10 · A read after a write could answer an uncoded 500 | #1542, #1544, #1555 |
| A-11 · Message pruning and chat lists had no tiebreak | #1506 |
| A-12 · Critical paths with no database test | #1501, #1535, #1538, #1544, #1547, #1555 |
| A-13 · Bull Board left out ten queues | #1531 |
| A-14 · The email queue was built at import | #1505 |
| A-15 · WhatsApp names were looked up one at a time | #1513 |
| A-16 · Internal reads that load every row | #1542 reads sessions in batches; the reads left whole say in their ports what bounds them |
| A-17 · Failures that lost their cause | #1545, #1555; the practice `lost-cause` refuses a new one, and the two left say why above them |
| A-18 · Small rules written many times | `uniqueViolationOf` and `foreignKeyViolationOf` in `backend-ddd`, `escapeLike` in `backend-core` |
| A-22 · Two listeners had no retry decision | #1547 |
| A-23 · Leftover casts and names | #1531, #1535, #1545 |
| A-24 · The guide and the scorecard trailed the code | this page, the guide and the scorecard; the agent rules follow in their own pull request |
| Two edits to one project, bot, task, milestone, skill or memory fact undid each other | #1552, #1555, #1562 |
| Text between `<` and `>` was deleted, and a NUL answered a 500 | #1561 |
| A preview hung when its host went away | #1560 |
| A one-time schedule took days that do not exist | #1563 |
| A-19 · Routes with no description, or an error they do not document | `route-documentation.spec.ts`, and the practices `undescribed-operation`, `misdescribed-answer` and `undocumented-failure` |
| A-25 · Nothing held the clock convention | `check:api-structure` (`clock-arithmetic`, `clock-read-unlisted`), and the practices `raw-time`, `clock-in-domain` and `clock-not-injected` |
| B-21 · Three classes made a folder for each call of the bots' engine | the engine makes and removes its own; `only-adapters-do-io` excuses no file |
| B-22 · Fields of the answers that can be null did not say when | each says it in its schema in `packages/api-contracts`; the practice `undescribed-null` holds it with no ledger |
| B-23 · Instants and lengths worked out by hand, and the time asked of the system | the injected `Clock`, `Time` and `Duration` everywhere; the practices `raw-time`, `clock-in-domain` and `clock-not-injected` hold it with no ledger |
| B-24 · Waits inside one process kept their deadline on the wall clock | `performance.now()` in a session wait, a cloud start's wait, a turn on a host and the two polls for a cloud reply |
| B-25 · A turn of a goal the person had replaced could pause or end the new one | `mayActOnGoal`, as loops have `mayActOnLoop` |
| B-26 · A memory dream that the provider refused for good went back to the queue eight times | `dreamJobOutcome` ends a dream on any `isFinalRefusal`; a summary's fold still ends only on a refusal of the account (`foldJobOutcome`) |
| B-33 · Routes that take a body or a query did not say that their schema can refuse it | each names `VALIDATION_FAILED` on its 400; the practice `undocumented-failure` reads it off the `@Body()` or `@Query()` and holds it with no ledger |

## Tracked elsewhere

Open work on D6 and D7 that has an owner already. It is linked so that it stays
visible; do not open a second assignment for it from here.

| Decision | What is open | Where it is tracked |
| --- | --- | --- |
| D6, exact money | Costs are still numbers on the wire. Stage 1 of the six-stage move to decimal strings is done (#1510); stages 2 to 6 are not started | [`packages/math`](../../packages/math/README.md#moving-the-cost-bridges-to-decimal-strings) |
| D7, the bot SDK | The bot-memory eval on our own loop passed on the final candidate, `16ff965f`. A later change to the bots needs it again before `main` | [scorecard, "Required before `main`"](./SCORECARD.md#required-before-main) |
| D7, the bot SDK | No product outside the API uses `packages/agents-sdk`. The API imports it through the older `@oppenheimer/backend-agents/sdk` name, a re-export kept for compatibility | REF-063 in the [scorecard](./SCORECARD.md#shipped-and-pending) |

## Compatibility holds

Do not change these inside a quality batch. Each needs a consumer migration that
someone approved.

- **The 22 public array routes.** They answer a bare array because clients read
  them that way. Each has a paged sibling for new clients. Removing or capping one
  is **not** authorized here. The list is `LEDGER` in
  `scripts/checks/api/structure/ledger.mjs`, and the reason is in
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
- **Exports with no caller**, kept by REF-074.

## How to measure again

From the repository root:

```bash
node scripts/checks/api/structure.mjs                 # modules, and the 22 holds
pnpm --filter @oppenheimer/api arch                  # boundaries
node scripts/checks/repo/duplication.mjs --list            # copied code, largest first
node scripts/checks/repo/practices.mjs --list                                 # hits still in ledgers, by practice
```
