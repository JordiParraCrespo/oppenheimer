# Architecture scorecard

How far the API is from [its own contract](./ARCHITECTURE.md), measured before
and after the architecture refactor. How to work inside the contract is
[`CONTRIBUTING.md`](./CONTRIBUTING.md).

| | Commit | What it is |
| --- | --- | --- |
| Before | `04cacce07` | the last commit before the refactor, with 38 known exceptions |
| After | `056bbe4e9` | `api-arch-refactor`, with #1462, #1468, #1469, #1473 and #1474 merged since this page was first written at `d031e7219` |

The numbers below come from the commands at [the end of this
page](#how-to-measure). This is a snapshot: it is refreshed again when the
remaining workflows merge.

## The 38 exceptions

The structure check keeps a ledger: each place that breaks the contract, with
the reason it is still there. It went **from 38 to 22**. The checker itself
fails on an entry that no longer matches, so an entry leaves only when the code
is fixed.

| Exception | Before | After | |
| --- | ---: | ---: | --- |
| A mapper over 300 lines | 7 | **0** | shipped |
| A mapper that builds a domain event | 1 | **0** | shipped |
| A response DTO built outside a mapper | 8 | **0** | shipped |
| A list route with no page and no bound | 22 | **22** | pending, REF-062, issue #1383 |
| **Total** | **38** | **22** | |

**All 22 that remain are lists, and none of those has moved.** What the
refactor has finished so far is the mappers and the responses they build.

### Which change closed what

| Pull request | Ledger | Closed |
| --- | --- | --- |
| #1457 | 38 → 35 | `pull-request.mapper` and `host.mapper` over the cap; the domain event in `host.mapper` |
| #1461 | 35 → 26 | `automation`, `automation-run`, `bot-github-tool`, `bot-message` and `bot-session-tool` mappers over the cap; the response DTOs of `find-bot-goal`, `find-bot-loop`, `find-bot-suggestion` and `find-pending-bot-question` |
| #1462 | 26 → 22 | the response DTOs of `add-github-token`, `check-github-token`, `rename-github-token` and `open-telegram-owner-link` |

The other pull requests in the range changed no ledger entry.

### The seven mappers

| Mapper | Before | After |
| --- | ---: | ---: |
| `bots-chat/bot-message` | 642 | 205 |
| `automations/automation` | 503 | 269 |
| `bots-chat/bot-session-tool` | 474 | 60 |
| `bots-chat/bot-github-tool` | 452 | removed: what it held were rules, now domain policies |
| `hosts/host` | 425 | 187 |
| `automations/automation-run` | 421 | 282 |
| `pull-requests/pull-request` | 403 | 176 |

## Adoption of the shared patterns

A pattern that exists is not a pattern that is used. "Out of" is what the
number could reach, where that is known.

| Pattern | Before | After | Out of | Pending |
| --- | ---: | ---: | --- | --- |
| Imports of the pure `backend-ddd/domain` entrypoint (files) | 0 | 145 | — | |
| Domain files that load the ddd root, and TypeORM with it | 152 | 9 | 0 is the goal | paging helpers in `./domain` |
| Modules that raise named error classes | 0 | 4 | 28 with a catalog | REF-069 |
| Typed log builders | 0 | 12 | 238 logger calls, not all worth one | REF-070 |
| Files using `Time` or `Duration` | 0 | 125 | 25 files still call `Date.now()`; #1469 says which raw time stays, and why | |
| Files using `@oppenheimer/math` | 0 | 1 | — | REF-066 |
| Port fakes cast with `as unknown as …Port` (lines in specs) | 372 | 294 | 0 is the goal | REF-068 |
| Boundary rules in the API's dependency-cruiser config | 12 | 16 | — | |

The four new boundary rules are `production-imports-no-tests`,
`domain-loads-ddd-domain`, `only-wiring-imports-a-module` and
`config-imports-no-module`.

## Dependencies between modules

| Measure | Before | After | |
| --- | ---: | ---: | --- |
| Edges between modules | 134 | **125** | #1473: 9 removed, none added |
| Modules inside a cycle | 16 | **0** | #1473. A new cycle now fails `check:api-structure` |
| Files excused from the TypeORM boundary | 3 | **0** | #1473. One of the three no longer existed |

Imports *of* `auth` and `authz`, the kernel, are not counted, so the cycles they
form with some features do not show. The 7 edges the kernel has to features are
in the 125. The three files in the last row were `authz`'s.

## What did not improve

| Measure | Before | After | Reading |
| --- | ---: | ---: | --- |
| Production files, API | 3,368 | 3,409 | up 41: the split mappers became more files |
| Production lines, API | 243,342 | 245,058 | up 0.7 %. The rules moved, they did not shrink |
| Mapper lines | 14,406 | 12,896 | down 11 %, while the total above rose |
| Duplicated production code | 0.83 % | 0.83 % | unchanged, budget 0.85 % |
| Duplicated test code | 2.38 % | 2.43 % | **slightly worse**, budget 2.64 % |
| `as never` in specs | 162 | 168 | **slightly worse** |
| Listeners whose failure is not retried | 33 of 58 | 33 of 58 | unchanged. [Tracked on its own](#residual-the-33-listeners) |
| Bare Nest exceptions | 2 | 2 | unchanged, both on the metrics probe |
| `new Date()` in production | 262 | 263 | one more |

Three mappers sit just under the cap: `bot-product-offer` (298),
`bot-peer-tool` (295) and `bot-plan-tool` (293). The next field added to one
of them means moving a rule out first.

## Shipped and pending

**Shipped on this branch**: the mapper limits and the response DTOs with no
exceptions, module boundaries without cycles, the pure ddd entrypoint, the
guard that keeps test code out of production, `Time` and `Duration` for elapsed
time, the batched inbound-event insert,
the owner-local task filters, bounded voice transport, the reads and writes of
#1468, the typed fakes in `projects`, `sessions`, `bots-chat` and `update-bot`,
and the engine's written contract.

**Pending**, by the assignment that owns it:

| Area | Owner | State on this branch |
| --- | --- | --- |
| List contracts, generated clients | REF-062 | 22 ledger entries. #1472 |
| Portable bot SDK | REF-063 | the engine and its contract; no consumer outside the API. #1463 |
| Monetary arithmetic | REF-066 | 1 file, a rate; `Money` has no consumer. #1470 |
| Zod | REF-067 | not measured here. #1476 |
| Test doubles | REF-068 | 294 casts. #1482 |
| Errors | REF-069 | 4 of 28 modules. #1466 |
| Logs | REF-070 | 4 modules, 12 builders. #1464 |
| Cache | REF-071 | the contract is shipped; see the guide. #1465 |
| Transport | REF-072 | 4 private bounded readers, no shared one. #1475 |
| Cleanup | REF-074 | not measured here. #1471 |

Each number is that assignment's open pull request; none of them is counted on
this page.

**Landed since the first version of this page**: REF-061 (#1462), REF-065
(#1469), REF-073 (#1468) and REF-075 (#1473). What each left behind:

- **REF-065** left `Clock` bound nowhere in the API, and nothing rejects new raw
  time arithmetic.
- **REF-073** changed the hottest reads and writes and added two indexes; its
  measurements are in #1468. It did not move writes onto the shared helpers:
  `writeVersioned` still has one caller and the base's `saveIf` none.
- **REF-075** left the kernel's cycles, and some modules still take another's
  whole repository port.

## Residual: the 33 listeners

**Residual work of its own, with no assignment.** Nothing here changes runtime
behavior, and no open pull request does either.

33 of the 58 `@OnEvent` listeners do not set `suppressErrors: false`. When one
fails, Nest logs the error, the outbox marks the row delivered, and nothing
runs it again. The table says what a lost failure costs today, worst first.
"Repaired by" is what puts it right without a retry.

| Module | Listener on | Lost when it fails | Repaired by |
| --- | --- | --- | --- |
| `hosts` | `HostRegistered` | the security email that a machine was paired | nothing |
| `hosts` | `HostNetworkChanged` | the security email that a host moved network | nothing |
| `sessions` | `HostUnpaired` (stop) | sessions of a removed host stay shown as running | nothing found |
| `sessions` | `HostUnpaired` (wipe) | sessions of a wiped host stay open | nothing found |
| `automations` | `ExternalEventReceived` | the runs that event should start | nothing found |
| `automations` | `SlackAccessLost` | a routine that can no longer run looks healthy | only if a Slack message still starts a run: the routine is paused then |
| `bots-chat` | `BotRoutineChanged` | the line in the bot's chat | nothing |
| `bots-chat` | `AutomationRunChanged` | the line saying a routine's run failed | nothing |
| `automations` | `HostUnpaired` | its automations are not paused at once | each is paused when it next fails to dispatch |
| `automations` | `ProjectArchived` | the same, for a retired project | the same |
| `pull-requests` | `PullRequestTouched` | the queue shows an old state | the periodic sync |
| `hosts` | `ClaudeRemoteControlChanged` | online hosts keep the old setting | the next time each host connects |
| `projects` | `OrganizationCreated` | the workspace's Unassigned project | created on first use |
| `projects` | `PersonalWorkspaceProvisioned` | the same | the same |
| `relay` | `HostUnpaired` | the link is not closed at once | the next heartbeat, without the request to wipe |
| `api-tokens` | `ApiTokenRevoked` | a cached session is not cleared; the token is already refused | the cache entry expires, within 9 minutes |
| `users` | `UserDeleted` | a log line: this listener only logs | not needed |
| `workspace-events` | 16 listeners, below | open consoles are not told to refresh | the next event, the stream reconnecting, or a reload; hosts, runs, bot activity and the open Inbox also poll |

The 16 in `workspace-events`: `ArtifactChanged`, `AutomationRunChanged`,
`SessionUpdated` (twice), `BotApprovalChanged`, `BotNoticeChanged`,
`BotTurnChanged`, `HostRegistered`, `HostRenamed`, `HostUnpaired`,
`InboxMarkChanged`, `InboxReportChanged`, `TaskChanged`, `MilestoneChanged`,
`ProjectChanged` and `ProjectArchived`. The bus they publish on,
`redis-workspace-events.adapter.ts`, says a refused publish is delivered again
by the outbox. For these 16 it is not.

**Before turning the retry on for one:** a retried row runs *every* listener of
that event again, so each of them has to be safe to repeat.

**Done when** each of the 33 either sets `suppressErrors: false` or says why it
may drop a failure, and a check refuses a listener that does neither.

## Gaps no assignment names

Found while writing the guide, and left as they are: this change is
documentation only.

1. **CI never type-checks an API spec.** A fake can drift from its port
   unnoticed.
2. **CI does not check that `openapi.json` and the generated client are
   current.** Forgetting `pnpm generate:api-client` passes.
3. **`@ApiProblemResponse` is not checked** against what a route can raise.
4. **The engine's purity is a written rule.** Nothing fails if
   `backend-engine` imports NestJS.
5. **Bull Board shows 10 queues from a list in `main.ts`.** Registering a queue
   does not add it.
6. **`scripts/evals/README.md` says `writeReport` records a green eval.**
   Importing `bot-turn.ts` does. The file is outside this change's paths.
7. **A forged inbox cursor answers a 500.** `inbox-report-cursor.policy.ts`
   builds its cursor without `key: isPrintedTimestamptz`, so a key that is no
   instant reaches Postgres's cast instead of being refused with a 400.
8. **Five files outside this change's paths describe a persistence deny-list
   that no longer exists**: `packages/frontend/core/AGENTS.md`,
   `packages/frontend/mobile/{AGENTS,README,ARCHITECTURE}.md` and
   `apps/web/ARCHITECTURE.md`. The `scaffold-feature` skill does too.

## How to measure

From the repository root, on the commit you want to measure. For the before
column, `git worktree add /tmp/before 04cacce07` and run them there.

```bash
A=apps/api/src
prod()  { find $A -name '*.ts' -not -name '*.spec.ts' -not -path '*/__tests__/*' \
            -not -name '*.gen.ts' -not -path '*/migrations/*'; }
specs() { find $A -name '*.spec.ts' -o -path '*/__tests__/*.ts'; }

# The ledger, by kind
node scripts/check-api-structure.mjs
grep -oE "kind: '[a-z-]+'" scripts/check-api-structure.mjs | sort | uniq -c

# Size, and the mappers
prod | wc -l; prod | xargs cat | wc -l
find $A -maxdepth 2 -name '*.mapper.ts' | xargs wc -l | sort -rn | head

# Edges between modules. The check above fails on a cycle
node -p "Object.values(require('./apps/api/module-graph.json').modules).flat().length"

# Adoption
prod | xargs grep -lE "backend-ddd/domain'" | wc -l
prod | grep /domain/ | xargs grep -lE "from '@oppenheimer/backend-ddd'" | wc -l
prod | xargs grep -l namedErrorClass | cut -d/ -f4 | sort -u | wc -l
prod | grep -- '-log.factory.ts' | xargs grep -hE '^export (function|const) \w+Log\b' | wc -l
prod | xargs grep -oE 'logger\.(log|warn|error|debug)\(' | wc -l
prod | xargs grep -lE '\b(Duration|Time)\.(days|hours|minutes|seconds|milliseconds|now|of|from)' | wc -l
prod | xargs grep -l 'Date.now()' | wc -l
prod | xargs grep -o 'new Date()' | wc -l
prod | xargs grep -l '@oppenheimer/math' | wc -l
prod | xargs grep -hE '^\s*@OnEvent\(' | wc -l
prod | xargs grep -hA1 -E '^\s*@OnEvent\(' | grep -c suppressErrors

ls $A/*/domain/*.errors.ts | cut -d/ -f4 | sort -u | wc -l
prod | xargs grep -nE 'new (NotFound|Forbidden|Unauthorized|BadRequest|Conflict|Http)Exception\(' | wc -l
node -p "require('./apps/api/.dependency-cruiser.cjs').forbidden.length"   # needs pnpm install

# Tests, and duplication
find $A -name '*.spec.ts' | xargs grep -hE 'as unknown as \w+Port\b' | wc -l
specs | xargs grep -o 'as never' | wc -l
node scripts/check-duplication.mjs
```

The `kind:` count also lists two kinds the checker raises about the ledger
itself, once each. They are not entries.

**To refresh this page**: merge the target into the branch, run the block, move
the "After" commit, and move each finished row from *pending* to *shipped* with
its pull request. Then check every relative link and heading anchor in the
changed pages: no CI step does. Leave the "Before" column alone.
