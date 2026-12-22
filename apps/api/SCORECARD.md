# Architecture scorecard

How far the API is from [its own contract](./ARCHITECTURE.md), measured before
and after the architecture refactor. How to work inside the contract is
[`CONTRIBUTING.md`](./CONTRIBUTING.md).

| | Commit | What it is |
| --- | --- | --- |
| Before | `04cacce07` | the last commit before the refactor, with 38 known exceptions |
| After | `d031e7219` | `api-arch-refactor`, with the refactor's pull requests up to #1461 merged |

The numbers below come from the commands at [the end of this
page](#how-to-measure). This is a snapshot: it is refreshed when the remaining
workflows merge.

## The 38 exceptions

The structure check keeps a ledger: each place that breaks the contract, with
the reason it is still there. It went **from 38 to 26**. The checker itself
fails on an entry that no longer matches, so an entry leaves only when the code
is fixed.

| Exception | Before | After | |
| --- | ---: | ---: | --- |
| A mapper over 300 lines | 7 | **0** | shipped |
| A mapper that builds a domain event | 1 | **0** | shipped |
| A response DTO built outside a mapper | 8 | **4** | pending, REF-061 |
| A list route with no page and no bound | 22 | **22** | pending, REF-062, issue #1383 |
| **Total** | **38** | **26** | |

**22 of the 26 that remain are the lists, and none of those has moved.** What
the refactor has finished so far is the mappers.

### Which change closed what

| Pull request | Ledger | Closed |
| --- | --- | --- |
| #1457 | 38 → 35 | `pull-request.mapper` and `host.mapper` over the cap; the domain event in `host.mapper` |
| #1461 | 35 → 26 | `automation`, `automation-run`, `bot-github-tool`, `bot-message` and `bot-session-tool` mappers over the cap; the response DTOs of `find-bot-goal`, `find-bot-loop`, `find-bot-suggestion` and `find-pending-bot-question` |

The other pull requests in the range changed no ledger entry.

### The seven mappers

| Mapper | Before | After |
| --- | ---: | ---: |
| `bots-chat/bot-message` | 642 | 205 |
| `automations/automation` | 503 | 269 |
| `bots-chat/bot-session-tool` | 474 | 60 |
| `bots-chat/bot-github-tool` | 452 | removed: what it held were rules, now domain policies |
| `hosts/host` | 425 | 187 |
| `automations/automation-run` | 421 | 279 |
| `pull-requests/pull-request` | 403 | 176 |

### The four response DTOs left

`github`: `add-github-token`, `check-github-token`, `rename-github-token`.
`telegram`: `open-telegram-owner-link`. Pull request #1462 is open against
them and is not counted here.

## Adoption of the shared patterns

A pattern that exists is not a pattern that is used. "Out of" is what the
number could reach, where that is known.

| Pattern | Before | After | Out of | Pending |
| --- | ---: | ---: | --- | --- |
| Imports of the pure `backend-ddd/domain` entrypoint (files) | 0 | 145 | — | |
| Domain files that load the ddd root, and TypeORM with it | 152 | 9 | 0 is the goal | paging helpers in `./domain` |
| Modules that raise named error classes | 0 | 4 | 28 with a catalog | REF-069 |
| Typed log builders | 0 | 12 | 238 logger calls, not all worth one | REF-070 |
| Files using `Time` or `Duration` | 0 | 10 | 43 files still call `Date.now()` | REF-065 |
| Files using `@oppenheimer/math` | 0 | 1 | — | REF-066 |
| Port fakes cast with `as unknown as …Port` (lines in specs) | 372 | 290 | 0 is the goal | REF-068 |
| Boundary rules in the API's dependency-cruiser config | 12 | 14 | — | |

The two new boundary rules are `production-imports-no-tests` and
`domain-loads-ddd-domain`.

## What did not improve

| Measure | Before | After | Reading |
| --- | ---: | ---: | --- |
| Production files, API | 3,368 | 3,402 | up 34: the split mappers became more files |
| Production lines, API | 243,342 | 244,427 | up 0.4 %. The rules moved, they did not shrink |
| Mapper lines | 14,406 | 12,876 | down 11 %, while the total above rose |
| Edges between modules | 134 | 134 | unchanged. REF-075 |
| Duplicated production code | 0.83 % | 0.83 % | unchanged, budget 0.85 % |
| Duplicated test code | 2.38 % | 2.43 % | **slightly worse**, budget 2.64 % |
| `as never` in specs | 162 | 165 | **slightly worse** |
| Listeners whose failure is not retried | 33 of 58 | 33 of 58 | unchanged. No assignment owns it |
| Bare Nest exceptions | 2 | 2 | unchanged, both on the metrics probe |
| `new Date()` in production | 262 | 262 | unchanged |

Three mappers sit just under the cap: `bot-product-offer` (298),
`bot-peer-tool` (295) and `bot-plan-tool` (293). The next field added to one
of them means moving a rule out first.

## Shipped and pending

**Shipped on this branch**: the mapper limits with no exceptions, the pure ddd
entrypoint, the guard that keeps test code out of production, the batched
inbound-event insert, the owner-local task filters, bounded voice transport,
the typed fakes in `projects`, `sessions`, `bots-chat` and `update-bot`, and
the engine's written contract.

**Pending**, by the assignment that owns it:

| Area | Owner | State on this branch |
| --- | --- | --- |
| Provider response DTOs | REF-061 | 4 ledger entries |
| List contracts, generated clients | REF-062 | 22 ledger entries |
| Portable bot SDK | REF-063 | the engine and its contract; no consumer outside the API. Pull request #1463 is open and not counted here |
| Time | REF-065 | 10 files; `Clock` is not bound |
| Monetary arithmetic | REF-066 | 1 file, a rate; `Money` has no consumer |
| Zod | REF-067 | not measured here |
| Test doubles | REF-068 | 290 casts |
| Errors | REF-069 | 4 of 28 modules |
| Logs | REF-070 | 4 modules, 12 builders |
| Cache | REF-071 | the contract is shipped; see the guide |
| Transport | REF-072 | 4 private bounded readers, no shared one |
| SQL | REF-073 | `writeVersioned` has 1 caller, `saveIf` none |
| Cleanup | REF-074 | not measured here |
| Module edges | REF-075 | 134 edges, mutual pairs allowed |

## Gaps no assignment names

Found while writing the guide, and left as they are: this change is
documentation only.

1. **33 event listeners lose a failure.** They do not set
   `suppressErrors: false`, so Nest logs the error and the outbox marks the
   row delivered. Decide each one, then hold it with a check.
2. **CI never type-checks an API spec.** A fake can drift from its port
   unnoticed.
3. **CI does not check that `openapi.json` and the generated client are
   current.** Forgetting `pnpm generate:api-client` passes.
4. **`@ApiProblemResponse` is not checked** against what a route can raise.
5. **A dead ledger entry.** `.dependency-cruiser.cjs` still excuses
   `active-organization.resolver.ts`, which no longer exists; unlike the
   structure check, that file does not fail on a stale entry.
6. **Two `authz` files inject TypeORM repositories** and wait for a port:
   `principal-residency.policy.ts` and `scope.resolver.ts`.
7. **The engine's purity is a written rule.** Nothing fails if
   `backend-engine` imports NestJS.
8. **Bull Board shows 10 queues from a list in `main.ts`.** Registering a queue
   does not add it.
9. **`scripts/evals/README.md` says `writeReport` records a green eval.**
   Importing `bot-turn.ts` does. The file is outside this change's paths.

10. **A forged inbox cursor answers a 500.** `inbox-report-cursor.policy.ts`
    builds its cursor without `key: isPrintedTimestamptz`, so a key that is no
    instant reaches Postgres's cast instead of being refused with a 400.
11. **`oppctl restore` cannot undo a completed deploy's migration.** It
    restarts the current release, which migrates the restored database again;
    `deploy/dev/README.md` offers it for that case.
12. **Four files outside this change's paths describe a persistence deny-list
    that no longer exists**: `packages/frontend/core/AGENTS.md`,
    `packages/frontend/mobile/{README,ARCHITECTURE}.md` and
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

# Edges between modules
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
its pull request. Leave the "Before" column alone.
