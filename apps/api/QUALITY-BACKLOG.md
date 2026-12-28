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

**Priority.** *P2*: a wrong answer or lost data a person can reach. *P3*: upkeep,
with no wrong behavior today, or a wrong answer that is rare and recoverable.
No P1 (a lost or wrong write that touches access) is open.

The structure holds: `check:api-structure` passes over 38 modules, with 22
violations in its ledger, all kept on purpose ([holds](#compatibility-holds)).

## Open findings

### From the audit

**A-19 · Contract documentation has holes.** P3. *Measured.* New code is held by the
practices `undocumented-failure`, `undescribed-operation`, `misdescribed-answer` and
`undescribed-null`; what is left is in their ledgers. Of 408 operations, 53 have no
description, down from 81: most in `admin`, `organizations`, `users` and `profile`. Of
these, 34 write, and 26 of them say nowhere on the route what they refuse: they are the
ledger of `undescribed-operation`. That of `misdescribed-answer` is 15 routes that send
a 201 and describe a 200. Four routes with an id in the path document
no 4xx but 401 and 403 (`releaseCloudReply`, `confirmCloudReply` and the two Google
connection removals); each says in its description or its answer that an unknown id
does nothing.
*Accept:* the four ledgers are empty. Describe a property only when its name does not
say enough.

**A-20 · Large files.** P3, open by choice. *Measured.*
`sessions/database/work-session.repository.ts` (1,112 lines),
`bots-chat/database/bot-turn.repository.ts` (1,029) and
`automations/database/automation-run.repository.ts` (823) are long and clear, and
splitting them would spread one transaction over several files. The modules with a
crowded `application/` or `domain/` (`bots-chat`, `sessions`, `hosts`, `github`,
`voice`, `automations`, `bots`) sort it in folders by capability; `database/` and
`infrastructure/` stay flat, 66 files in `bots-chat/database`. Three mappers in `bots-chat`
(`bot-product-offer`, `bot-peer-tool`, `bot-plan-tool`) are within seven lines of
the 300 cap.
*Accept:* moves alone, in their own pull request, with the same exports, provider
graph and OpenAPI document. Line count is a reason to look, not a target.

**A-21 · Three risky commands have no spec.** P3. *Measured* by name:
`sign-out-device-account`, `sign-out-all-device-accounts` and
`delete-model-provider-credential`. About a third of all use cases are named in no
spec; most only forward, and need none.
*Accept:* each of the three has a test that names the behavior it protects.

**A-25 · Old time arithmetic, and rules that read the clock.** P3. *Measured.* New
code is held: `raw-time` refuses an instant or a length worked out by hand,
`clock-in-domain` a rule that asks what time it is. Their ledgers hold about fifty
places in production, many more in specs, and the 18 rules or calls that leave the
instant to the clock. A file that calls `Date.now()` to read one instant and hand it on
may keep it. `Clock` is bound nowhere in the API: passing `now` as an argument is the
way.
*Accept:* the production entries of the two ledgers are gone, or say why above the line.

### Found since

| Id | What is wrong | Where | Priority, how sure |
| --- | --- | --- | --- |
| B-01 | A vendor's own error text reaches the public `detail` of a 4xx | `packages/backend/core/src/upstream/upstream-limiter.ts`, `github/infrastructure/github-http.adapter.ts`, `auth/infrastructure/better-auth.util.ts` | P3, read |
| B-02 | The daily send limit counts first and records after, so parallel sends can pass it. Both are in the ledger of `count-then-insert`, with nine other caps counted outside the write | `whatsapp/commands/send-whatsapp-message`, `telegram/commands/send-telegram-message` | P2, read |
| B-03 | A name made only of spaces is accepted at sign-up and on the user and admin routes | `packages/shared/src/schemas/{auth,user,admin}.schema.ts` | P3, read |
| B-04 | Two saves at once of the automation limits, the voice settings or the utility model can lose one: each writes the whole row. The automation limits are the worse case, because a request that names one limit also writes back the others as it read them | `automations/commands/update-automation-settings`, `voice/database/voice-settings.repository.ts`, `bots/database/utility-model-settings.repository.ts` | P2 for the automation limits, P3 for the others; read |
| B-05 | Filing a task into a milestone while it is moved or deleted answers a 500 | `tasks` | P3, reported |
| B-06 | A bot patching a skill's text can replace a change made to the same text at the same moment | `bots`, `bots-chat` | P3, reported |
| B-07 | Changing only a task's time, or an event's hours, can undo a move made seconds earlier | `tasks`, `calendar`, the console's forms | P3, reported |
| B-08 | A bot is not told when a pull request's files, comments or activity were cut short, and the note for a cut-short repository list does not name the 10,000 limit, so some replies blame permissions | `bots-chat/application/github` | P3, reported |
| B-09 | A GitHub token's scope stops at 1,000 repositories and cannot say so without a new column | `github` | P3, reported |
| B-10 | Three classes make a folder for each call of the bots' engine and remove it, though the engine makes its own when it is given no `scratchDir`. Leave it out of the calls and of `BotTurnRunIo`, then delete their three entries under `only-adapters-do-io` in `.dependency-cruiser.cjs` and in `module-boundary-rules.spec.ts` | `bot-completion.resolver.ts`, `bot-subagent-runner.factory.ts` and `bot-turn-key-failover.resolver.ts` in `bots-chat/application/turns`, `bots-chat/commands/run-bot-turn` | P3, read |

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
| A-17 · Failures that lost their cause | #1545, #1555; the practice `lost-cause` refuses a new one and lists the few left, mostly deliberate |
| A-18 · Small rules written many times | `uniqueViolationOf` and `foreignKeyViolationOf` in `backend-ddd`, `escapeLike` in `backend-core` |
| A-22 · Two listeners had no retry decision | #1547 |
| A-23 · Leftover casts and names | #1531, #1535, #1545 |
| A-24 · The guide and the scorecard trailed the code | this page, the guide and the scorecard; the agent rules follow in their own pull request |
| Two edits to one project, bot, task, milestone, skill or memory fact undid each other | #1552, #1555, #1562 |
| Text between `<` and `>` was deleted, and a NUL answered a 500 | #1561 |
| A preview hung when its host went away | #1560 |
| A one-time schedule took days that do not exist | #1563 |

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

## How to measure again

From the repository root:

```bash
node scripts/check-api-structure.mjs                 # modules, and the 22 holds
pnpm --filter @oppenheimer/api arch                  # boundaries
node scripts/check-duplication.mjs --list            # copied code, largest first
node scripts/check-practices.mjs --only raw-time --list                # A-25, and --only clock-in-domain
node scripts/check-practices.mjs --only undocumented-failure --list    # A-19, and the other three
# A-19: operations with no description
node -p "Object.values(require('./apps/api/openapi.json').paths).flatMap(Object.values).filter((o) => o.responses && !o.description).length"
```
