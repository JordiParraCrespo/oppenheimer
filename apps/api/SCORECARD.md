# Architecture scorecard

How far the API is from [its own contract](./ARCHITECTURE.md), measured before
and after the architecture refactor. How to work inside the contract is
[`CONTRIBUTING.md`](./CONTRIBUTING.md).

| | Commit | What it is |
| --- | --- | --- |
| Before | `04cacce07` | the last commit before the refactor, with 38 known exceptions |
| After | `dc8aca2f` | `api-arch-refactor`, with the code of every workflow of the refactor merged |
| Now | `45bc04b3` | the same branch on 24 December 2026, after the [backlog](./QUALITY-BACKLOG.md) and a second review were worked through |

The numbers below come from the commands at [the end of this
page](#how-to-measure). This is a snapshot, not a page kept current. A table with
no "Now" column has not changed since "After".

Since then `pnpm check:practices` reads more than these commands count: a response
written out as a literal, a double cast or written by hand in any spec, a length of
time spelled out in digits. What is left of it is in its ledgers
([what they are](./CONTRIBUTING.md#18-what-is-enforced-and-what-is-not)), so a zero
below is a zero of what was counted here.

The bot-memory evaluation, which has to pass on a live model before `main`,
passed on the final candidate. A later change to the bots needs it again:
[the run and what it covers](#required-before-main).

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
| A list route with no page and no bound | 22 | **22** | each now has a page beside it; the old array is kept |
| **Total** | **38** | **22** | |

**The 22 that remain are old arrays, kept on purpose.** #1472 gave each of
those routes `GET <list>/page`, and the console, the phone and `opp` read it
where they need the list. The array still answers as before, for readers
outside this repository, so its entry stays: only its reason changed. Retiring
an array is what removes an entry, and nobody has decided when.

### Which change closed what

| Pull request | Ledger | Closed |
| --- | --- | --- |
| #1457 | 38 → 35 | `pull-request.mapper` and `host.mapper` over the cap; the domain event in `host.mapper` |
| #1461 | 35 → 26 | `automation`, `automation-run`, `bot-github-tool`, `bot-message` and `bot-session-tool` mappers over the cap; the response DTOs of `find-bot-goal`, `find-bot-loop`, `find-bot-suggestion` and `find-pending-bot-question` |
| #1462 | 26 → 22 | the response DTOs of `add-github-token`, `check-github-token`, `rename-github-token` and `open-telegram-owner-link` |

#1472 rewrote the reason of the 22 and removed none. The other pull requests in
the range changed no ledger entry.

### The seven mappers

| Mapper | Before | After |
| --- | ---: | ---: |
| `bots-chat/bot-message` | 642 | 205 |
| `automations/automation` | 503 | 269 |
| `bots-chat/bot-session-tool` | 474 | 60 |
| `bots-chat/bot-github-tool` | 452 | removed: what it held were rules, now domain policies |
| `hosts/host` | 425 | 200 |
| `automations/automation-run` | 421 | 282 |
| `pull-requests/pull-request` | 403 | 176 |

## Adoption of the shared patterns

A pattern that exists is not a pattern that is used, so this counts the uses.

| Pattern | Before | After | Now | Reading |
| --- | ---: | ---: | ---: | --- |
| Unbounded arrays with a page beside them | 0 | 22 | 22 | all of them |
| Modules whose errors are named classes | 0 | 29 | 29 | all 28 with a catalog, and `bots-chat`, which raises the catalog of `bots` |
| Plain `new AppError(` in production | 548 | 12 | 12 | what stays plain is [listed](../docs/docs/errors.md#what-is-raised-without-a-named-class) |
| Port fakes cast with `as unknown as …Port` (lines in specs) | 372 | **0** | 1 | 0 is the goal; the one is in `tasks.integration.spec.ts` |
| Any double cast in specs (`as unknown as`, `as never`, `as any`) | 1,067 | 14 | 18 | most are deliberately invalid input |
| Imports of the pure `backend-ddd/domain` entrypoint (files) | 0 | 145 | 147 | |
| Domain files that load the ddd root, and TypeORM with it | 152 | 9 | **0** | #1495: a cursor policy imports `backend-ddd/paging` |
| Typed log builders | 0 | 29 | 30 | in 15 modules, beside 245 logger calls, not all worth one |
| Log calls whose text is prose | 26 | 2 | 2 | both kept because something matches their text |
| Bare `fetch` calls to a vendor | 7 | **0** | **0** | 7 files use the shared `fetchUpstream`; Gmail and Calendar reach it through `GoogleOAuthClient` |
| Files that build a cache key with `cacheKey` | 0 | 22 | 22 | a spec holds one owner for each namespace. The command answers 1 on the before commit: a private method of the same name |
| Files using `Time` or `Duration` | 0 | 122 | 139 | counted on 31 December 2026; one file still calls `Date.now()`, down from 25: the script that names a migration, in `CLOCK_READS` of `scripts/checks/api/structure/clock-readers.mjs` |
| Files that compute with `@oppenheimer/math` or `shared/decimal` | 0 | 11 | 10 | costs stay numbers on the wire for now, for compatibility |
| Nullable enums the generated client typed as never null | 16 | **0** | **0** | of 49, #1472; `openapi-document.spec.ts` refuses a new one |
| Zod versions in the lockfile | 2 | **1** | **1** | #1476 |
| Boundary rules in the API's dependency-cruiser config | 12 | 16 | 16 | |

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

| Measure | Before | After | Now | Reading |
| --- | ---: | ---: | ---: | --- |
| Production files, API | 3,368 | 3,544 | 3,559 | **up 191**: mostly 22 page routes, 26 error factories, 18 log files, and the split mappers |
| Production lines, API | 243,342 | 250,217 | 253,058 | **up 4.0 %**. The refactor added code; it did not shrink the API |
| Listeners whose failure is not retried | 33 of 58 | 33 of 58 | 2 of 61 | improved since, counted on 31 December 2026: the 2 are losses [accepted with a reason](#the-listeners-retry-decisions) |
| Bare Nest exceptions | 2 | 2 | 2 | unchanged, both on the metrics probe |
| `new Date()` in production | 262 | 266 | 269 | seven more |
| Exact cost sums in Analytics | 152 to 157 ms | 578 to 667 ms | not measured | **slower**, on 108,000 made-up rows, as #1470 measured it against its own base. No real workspace was measured |

And what did, before to now: mapper lines went from 14,406 to 13,225 (down 8 %),
and duplicated production code from 0.83 % to 0.76 % (budget 0.85 %). Duplicated
test code is where it was: 2.38 %, then 2.27 %, now 2.37 % (budget 2.64 %).

Four mappers sit just under the cap: `bot-product-offer` (298),
`bot-peer-tool` (295), `bot-plan-tool` (293) and `bot-turn` (289). The next
field added to one of them means moving a rule out first.

## Required before `main`

**Passed: the bot-memory eval on Oppenheimer's own loop, against a live z.ai
model, on the final candidate.** On 2026-12-23 the project owner approved
merging #1463 into `api-arch-refactor` with this run deferred. The deferral
covers that integration **only**.

It passed twice on 2026-12-24: at `e0c89a3c`, and again at `16ff965f` after the
bots' tools changed (#1559). A commit after `16ff965f` that changes what the run
covers needs a new run before it merges to `main`; one that does not keeps this
result. The parity specs do not replace it, because their model is scripted.

In an environment authorized to use a z.ai key, on the commit that would merge:

```bash
pnpm turbo run build --filter='@oppenheimer/api^...'
BOT_EVAL_ENGINE=own BOT_EVAL_MODEL=glm-5.4 BOT_EVAL_PROVIDER_KEY=<key> pnpm eval:bot-memory
```

That is all 27 cases, 3 runs each. It exits 0 only when every case is right on
most of its runs. A run on the default engine does not count: it never reaches
this loop. A commit after the run needs a new one if it changes what the run
covers ([`CONTRIBUTING.md`](./CONTRIBUTING.md#15-evals)).

The two runs:

| Record | First run | Final candidate |
| --- | --- | --- |
| Commit tested (full SHA) | `e0c89a3ce29a1431bb20e023bf4b3a6e0ca0b0b7` | `16ff965f09dcc5fcdbafb5bc32647a90359b1d2d` |
| Model and provider | `glm-5.4`, z.ai, on our own loop | `glm-5.4`, z.ai, on our own loop |
| Cases and runs | 27 cases, 3 runs each | 27 cases, 3 runs each |
| Result (runs right, cases failed, exit code) | 81 of 81, 0 failed, exit 0 | 81 of 81, 0 failed, exit 0 |

## Shipped and pending

The refactor is 15 assignments, REF-061 to REF-075. **The code of all of them
is merged**; REF-064 is this page and the guide. Pending are the decimal
migration in REF-066's row, the two gaps below and the
[backlog](./QUALITY-BACKLOG.md).

What each one left behind:

| Assignment | Pull request | Left behind |
| --- | --- | --- |
| REF-061 response DTOs | #1462 | nothing: the 29 responses still written out as literals went later, and the practice `hand-built-response` refuses new ones, with no ledger |
| REF-062 list pages, nullable enums in the client | #1472 | the 22 arrays; the page of a token's repositories bounds its answer, not its read |
| REF-063 bot SDK | #1463 | [the live eval](#required-before-main) passed; no product outside the API uses the SDK yet. It is `packages/agents-sdk` now, and its specs, its browser suite and a packed consumer do |
| REF-064 this guide | #1467 | what this page lists |
| REF-065 time | #1469 | `Clock` was bound nowhere in the API then; `ClockModule` binds it now, and the practice `clock-not-injected` refuses a read that goes round it. #1512 moved the hand-written expiries and elapsed times that it found; the rest have moved since, and the practice `raw-time` refuses new ones, with no ledger |
| REF-066 money | #1470 | costs are numbers on the wire, a temporary compatibility measure. The [six-stage move to decimal strings](../../packages/math/README.md#moving-the-cost-bridges-to-decimal-strings) has its first stage done, with the whole-response parity specs (#1510); the other five are planned |
| REF-067 one Zod | #1476 | text limits now count code points, so an emoji counts as one |
| REF-068 test doubles | #1482 | nothing: the ports with no typed fake and the specs that cast or wrote one out by hand went later, and the practices `port-without-a-fake` and `faked-by-cast` refuse new ones |
| REF-069 named errors | #1466 | typed error arguments, gap 9 |
| REF-070 logs | #1464 | two prose lines |
| REF-071 cache | #1465 | a caller that joined a load before an invalidation still gets its answer, once |
| REF-072 transport | #1475 | Resend, S3 and SMTP have no deadline of ours |
| REF-073 hot reads and writes | #1468 | the shared `writeVersioned` has one caller and the base's `saveIf` none; the writes that put old values back are gone but for three settings rows ([which write to use](./CONTRIBUTING.md#4-insert-and-update-boundaries)) |
| REF-074 cleanup | #1471 | public exports with no caller, kept because removing one changes a contract |
| REF-075 module boundaries | #1473 | the kernel's cycles. The modules that took another's whole repository port ask a narrow one now, and the practice `whole-repository-for-a-fact` has no ledger |

## The listeners' retry decisions

**Closed.** 33 of the 58 `@OnEvent` listeners used to leave Nest's default in
place, which logs a failure and never runs the listener again. Every listener now
says which it wants: of the 61 there are now, 59 are retried and 2 accept the
loss with a reason.
[`event-listener-retry.spec.ts`](./src/__tests__/event-listener-retry.spec.ts)
refuses a listener that says neither. #1489 decided 31 of them and #1547 the last
two.

**Before turning the retry on for one:** a retried row runs *every* listener of
that event again, so each of them has to be safe to repeat.

## Gaps

The first guide listed 13 gaps that no assignment covered. Twelve are closed:

| Gap | Closed by |
| --- | --- |
| 1. CI did not type-check the API's specs | #1491: the `Typecheck` step compiles them |
| 2. CI did not check `openapi.json` and the client | #1493: "API document and client are current" |
| 3. `@ApiProblemResponse` was not compared with what a route can raise | `route-documentation.spec.ts` for what a route's own files raise, and the practice `undocumented-failure` for what every handler it sends to raises by name, and what a function of theirs raises whatever it is given, and what the schema of its body or query refuses. What an entity or a port refuses, and what a function refuses in some cases, is a reviewer's question. It has no ledger: no route it reads leaves one out |
| 4, 13. Engine purity, and the SDK's public API | #1490 |
| 5. Bull Board left out ten queues | #1531: it shows whatever is registered |
| 6. The evals' README named the wrong recorder | fixed with this table |
| 7. A forged cursor answered a 500 on two lists | #1484 |
| 8. Docs described a persistence deny-list that is now an allow-list | fixed with this table; the `AGENTS.md` files and the `scaffold-feature` skill change in a pull request of their own |
| 10. A 5xx logged twice at error level | #1485 |
| 11. Two outside calls that could go wrong after a crash | #1487 and #1488 |
| 12. A stall warning that could not fire | #1486 |

One is open:

- **9. Errors.** Typed error arguments and a check for undocumented `extensions`
  do not exist. A raise in a `catch` that drops its `cause` is refused now
  (`lost-cause`); the two that stay say why above them.

What is left to do in the code is in the [backlog](./QUALITY-BACKLOG.md).

## How to measure

From the repository root, on the commit you want to measure. For the before
column, `git worktree add /tmp/before 04cacce07` and run them there.

```bash
A=apps/api/src
prod()  { find $A -name '*.ts' -not -name '*.spec.ts' -not -path '*/__tests__/*' \
            -not -name '*.gen.ts' -not -path '*/migrations/*'; }
specs() { find $A -name '*.spec.ts' -o -path '*/__tests__/*.ts'; }
# The modules that those files are in, one inside another by its own path
modules() { sed -E "s#^$A/([^/]+/modules/[^/]+|[^/]+)/.*#\1#" | sort -u; }

# The ledger, by kind
node scripts/checks/api/structure.mjs
grep -oE "kind: '[a-z-]+'" scripts/checks/api/structure/ledger.mjs | sort | uniq -c

# Size, and the mappers
prod | wc -l; prod | xargs cat | wc -l
prod | grep '\.mapper\.ts$' | xargs wc -l | sort -rn | head

# Edges between modules. The check above fails on a cycle
node -p "Object.values(require('./apps/api/module-graph.json').modules).flat().length"

# Adoption
prod | xargs grep -lE "backend-ddd/domain'" | wc -l
prod | grep /domain/ | xargs grep -lE "from '@oppenheimer/backend-ddd'" | wc -l
prod | xargs grep -lE 'namedCatalogErrors\(' | modules | wc -l
prod | xargs grep -o 'new AppError(' | wc -l
prod | grep -E -- '-log\.(factory|util)\.ts' | xargs grep -hE '^export (function|const) \w+Log\b' | wc -l
prod | xargs cat | tr '\n' ' ' | grep -oE "logger\.(log|warn|error|debug)\(\s*[\`']" | wc -l
prod | xargs grep -l 'fetchUpstream(' | wc -l
prod | xargs grep -E '(^|[^.A-Za-z_])fetch\(' | grep -v 'signal: AbortSignal' | wc -l
prod | xargs grep -lE 'cacheKey(<|\()' | wc -l
find $A -path '*/queries/*-page' -type d | wc -l
prod | xargs grep -oE 'logger\.(log|warn|error|debug)\(' | wc -l
prod | xargs grep -lE '\b(Duration|Time)\.(days|hours|minutes|seconds|milliseconds|now|of|from)' | wc -l
prod | xargs grep -l 'Date.now()' | wc -l
prod | xargs grep -o 'new Date()' | wc -l
prod | xargs grep -lE '@oppenheimer/(math|shared/decimal)' | wc -l
prod | xargs grep -hE '^\s*@OnEvent\(' | wc -l
prod | xargs grep -hA4 -E '^\s*@OnEvent\(' | grep -c 'suppressErrors: false'   # retried
prod | xargs grep -hA4 -E '^\s*@OnEvent\(' | grep -c 'suppressErrors: true'    # loss accepted

prod | grep '/domain/[^/]*\.errors\.ts$' | modules | wc -l
prod | xargs grep -nE 'new (NotFound|Forbidden|Unauthorized|BadRequest|Conflict|Http)Exception\(' | wc -l
node -p "require('./apps/api/.dependency-cruiser.cjs').forbidden.length"   # needs pnpm install

# Nullable enums in the OpenAPI document that leave out null
node -p "let n = 0; (function w(x) { if (x && typeof x === 'object') { if (x.nullable && Array.isArray(x.enum) && !x.enum.includes(null)) n++; Object.values(x).forEach(w); } })(require('./apps/api/openapi.json')); n"

# Tests, and duplication
find $A -name '*.spec.ts' | xargs grep -hE 'as unknown as \w+Port\b' | wc -l
specs | xargs grep -hvE '^\s*(\*|//|/\*)' | grep -oE '\bas (unknown as|never\b|any\b)' | wc -l   # not in comments
node scripts/checks/repo/duplication.mjs
```

**To refresh this page**: merge the target into the branch, run the block, move
the "After" commit, and move each finished row from *pending* to *shipped* with
its pull request. Then check every relative link and heading anchor in the
changed pages: no CI step does. Leave the "Before" column alone.
