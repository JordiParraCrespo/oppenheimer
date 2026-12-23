# Architecture scorecard

How far the API is from [its own contract](./ARCHITECTURE.md), measured before
and after the architecture refactor. How to work inside the contract is
[`CONTRIBUTING.md`](./CONTRIBUTING.md).

| | Commit | What it is |
| --- | --- | --- |
| Before | `04cacce07` | the last commit before the refactor, with 38 known exceptions |
| After | `dc8aca2f` | `api-arch-refactor`, with the code of every workflow of the refactor merged |

The numbers below come from the commands at [the end of this
page](#how-to-measure). This is a snapshot, not a page kept current.

**The branch is not cleared for `main`.** One evaluation on a live model is
still owed: [what has to pass first](#required-before-main).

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

| Pattern | Before | After | Reading |
| --- | ---: | ---: | --- |
| Unbounded arrays with a page beside them | 0 | 22 | all of them |
| Modules whose errors are named classes | 0 | 29 | all 28 with a catalog, and `bots-chat`, which raises the catalog of `bots` |
| Plain `new AppError(` in production | 548 | 12 | what stays plain is [listed](../docs/docs/errors.md#what-is-raised-without-a-named-class) |
| Port fakes cast with `as unknown as …Port` (lines in specs) | 372 | **0** | the goal |
| Any double cast in specs (`as unknown as`, `as never`, `as any`) | 1,067 | 14 | most of the 14 are deliberately invalid input |
| Imports of the pure `backend-ddd/domain` entrypoint (files) | 0 | 145 | |
| Domain files that load the ddd root, and TypeORM with it | 152 | 9 | 0 is the goal; the paging helpers are not in `./domain` |
| Typed log builders | 0 | 29 | in 14 modules, beside 240 logger calls, not all worth one |
| Log calls whose text is prose | 26 | 2 | both kept because something matches their text |
| Bare `fetch` calls to a vendor | 7 | **0** | 7 files use the shared `fetchUpstream`; Gmail and Calendar reach it through `GoogleOAuthClient` |
| Files that build a cache key with `cacheKey` | 0 | 22 | a spec holds one owner for each namespace. The command answers 1 on the before commit: a private method of the same name |
| Files using `Time` or `Duration` | 0 | 122 | 25 files still call `Date.now()`; #1469 says which raw time stays, and why |
| Files that compute with `@oppenheimer/math` or `shared/decimal` | 0 | 11 | costs stay numbers on the wire for now, for compatibility |
| Nullable enums the generated client typed as never null | 16 | **0** | of 49, #1472; `openapi-document.spec.ts` refuses a new one |
| Zod versions in the lockfile | 2 | **1** | #1476 |
| Boundary rules in the API's dependency-cruiser config | 12 | 16 | |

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
| Production files, API | 3,368 | 3,544 | **up 176**: 22 page routes, 26 error factories, 18 log files, and the split mappers |
| Production lines, API | 243,342 | 250,217 | **up 2.8 %**. The refactor added code; it did not shrink the API |
| Listeners whose failure is not retried | 33 of 58 | 33 of 58 | unchanged. [Tracked on its own](#residual-the-33-listeners) |
| Bare Nest exceptions | 2 | 2 | unchanged, both on the metrics probe |
| `new Date()` in production | 262 | 266 | four more |
| Exact cost sums in Analytics | 152 to 157 ms | 578 to 667 ms | **slower**, on 108,000 made-up rows, as #1470 measured it against its own base. No real workspace was measured |

And what did: mapper lines went from 14,406 to 13,161 (down 9 %), duplicated
production code from 0.83 % to 0.76 % (budget 0.85 %) and duplicated test code
from 2.38 % to 2.27 % (budget 2.64 %).

Four mappers sit just under the cap: `bot-product-offer` (298),
`bot-peer-tool` (295), `bot-plan-tool` (293) and `bot-turn` (289). The next
field added to one of them means moving a rule out first.

## Required before `main`

**Open: the bot-memory eval on Oppenheimer's own loop, against a live z.ai
model.** On 2026-12-23 the project owner approved merging #1463 into
`api-arch-refactor` with this run deferred. The deferral covers that
integration **only**. The run must pass on the final candidate before anything
here merges to `main`.

It has never run on a working key: #1463's one attempt was refused with a 401,
so it says nothing about the model. The parity specs do not replace it, because
their model is scripted.

In an environment authorized to use a z.ai key, on the commit that would merge:

```bash
pnpm turbo run build --filter='@oppenheimer/api^...'
BOT_EVAL_ENGINE=own BOT_EVAL_MODEL=glm-5.4 BOT_EVAL_PROVIDER_KEY=<key> pnpm eval:bot-memory
```

That is all 27 cases, 3 runs each. It exits 0 only when every case is right on
most of its runs. A run on the default engine does not count: it never reaches
this loop. A commit after the run needs a new one if it changes what the run
covers ([`CONTRIBUTING.md`](./CONTRIBUTING.md#15-evals)).

Clear this only by filling in every row:

| Record | Value |
| --- | --- |
| Commit tested (full SHA) | not run |
| Model and provider | not run |
| Cases and runs | not run |
| Result (runs right, cases failed, exit code) | not run |

## Shipped and pending

The refactor is 15 assignments, REF-061 to REF-075. **The code of all of them
is merged**; REF-064 is this page and the guide. Pending are the eval above,
the decimal migration in REF-066's row, and the gaps below.

What each one left behind:

| Assignment | Pull request | Left behind |
| --- | --- | --- |
| REF-061 response DTOs | #1462 | nothing in the ledger |
| REF-062 list pages, nullable enums in the client | #1472 | the 22 arrays; the page of a token's repositories bounds its answer, not its read |
| REF-063 bot SDK | #1463 | [the live eval](#required-before-main); no product outside the API uses the SDK yet, only a spec's standalone process; gap 13 |
| REF-064 this guide | #1467 | what this page lists |
| REF-065 time | #1469 | `Clock` is bound nowhere in the API, and nothing rejects new raw time arithmetic |
| REF-066 money | #1470 | costs are numbers on the wire, a temporary compatibility measure. The [six-stage move to decimal strings](../../packages/math/README.md#moving-the-cost-bridges-to-decimal-strings) is planned and not started; its first stage has to add whole-response parity specs, which do not exist |
| REF-067 one Zod | #1476 | text limits now count code points, so an emoji counts as one |
| REF-068 test doubles | #1482 | some small ports still listed by hand; the specs' type errors, gap 1 |
| REF-069 named errors | #1466 | typed error arguments, and raises without a `cause`, gap 9 |
| REF-070 logs | #1464 | two prose lines; each 5xx still has two error-level lines, gap 10 |
| REF-071 cache | #1465 | a caller that joined a load before an invalidation still gets its answer, once |
| REF-072 transport | #1475 | Resend, S3 and SMTP have no deadline of ours; two calls that can repeat or orphan, gap 11 |
| REF-073 hot reads and writes | #1468 | `writeVersioned` still has one caller and the base's `saveIf` none |
| REF-074 cleanup | #1471 | public exports with no caller, kept because removing one changes a contract |
| REF-075 module boundaries | #1473 | the kernel's cycles; some modules still take another's whole repository port |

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

1. **CI never type-checks an API spec.** `port-fakes.spec.ts` now catches a
   method missing from a fake, and nothing else about its types. #1482 counted
   135 type errors in the API's specs, down from 296.
2. **CI does not check that `openapi.json` and the generated client are
   current.** Forgetting `pnpm generate:api-client` passes.
3. **`@ApiProblemResponse` is not checked** against what a route can raise.
4. **The engine's purity has no rule of its own.** Since #1463 a spec fails if
   a turn in a standalone process loads anything but the `agents` and `engine`
   packages, which would catch NestJS there. A type-only import, or a file that
   turn does not load, would pass.
5. **Bull Board shows 10 queues from a list in `main.ts`.** Registering a queue
   does not add it.
6. **`scripts/evals/README.md` says `writeReport` records a green eval.**
   Importing `bot-turn.ts` does. The file is outside this change's paths.
7. **A forged cursor answers a 500 on two lists.** The Inbox reports
   (`inbox-report-cursor.policy.ts`) and the session list
   (`session-list-cursor.policy.ts`, sorted by time) build their cursor without
   `key: isPrintedTimestamptz`, so a key that is no instant reaches Postgres's
   cast instead of being refused with a 400. The first was reproduced; the
   second is read from the code. The 22 new pages all check theirs.
8. **Five files outside this change's paths describe a persistence deny-list
   that no longer exists**: `packages/frontend/core/AGENTS.md`,
   `packages/frontend/mobile/{AGENTS,README,ARCHITECTURE}.md` and
   `apps/web/ARCHITECTURE.md`. The `scaffold-feature` skill does too.
9. **Design section 2.6, on errors, is not complete.** #1466 left typed error
   arguments, a check for undocumented `extensions`, and an inventory of 32
   raises in a `catch` that pass no `cause`. #1475 has closed some of those
   since. No assignment owns the rest.
10. **A 5xx is still logged twice at error level**, by the exception filter and
    by the request line. #1464 and #1475 each name it, and neither owns it.
11. **Two outside calls can go wrong after a crash**, both on the base too. An
    approved GitHub comment can be posted twice, and an automation paused or
    deleted before a lost cloud launch is retried leaves that agent running with
    nothing pointing at it. #1475 has the detail; the first needs a migration.
12. **A bot's warning that a session is stuck on a prompt can never fire.**
    `stallReasonOf` in `bot-subscription.policy.ts` asks for the place `host`,
    and a session's place is `worktree`, `folder` or `cloud`. Found by #1482.
13. **`pnpm check:public-api` does not read the SDK's entry.** It checks each
    package's `index.ts`, and the SDK is `@oppenheimer/backend-agents/sdk`. The
    rule `sdk-reaches-no-vendor` keeps agent SDKs out of it; no check covers
    other libraries in its types.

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
prod | xargs grep -lE 'namedCatalogErrors\(' | cut -d/ -f4 | sort -u | wc -l
prod | xargs grep -o 'new AppError(' | wc -l
prod | grep -E -- '-log\.(factory|util)\.ts' | xargs grep -hE '^export (function|const) \w+Log\b' | wc -l
prod | xargs cat | tr '\n' ' ' | grep -oE "logger\.(log|warn|error|debug)\(\s*[\`']" | wc -l
prod | xargs grep -l 'fetchUpstream(' | wc -l
prod | xargs grep -E '(^|[^.A-Za-z_])fetch\(' | grep -v 'signal: AbortSignal' | wc -l
prod | xargs grep -lE 'cacheKey(<|\()' | wc -l
ls -d $A/*/queries/*-page | wc -l
prod | xargs grep -oE 'logger\.(log|warn|error|debug)\(' | wc -l
prod | xargs grep -lE '\b(Duration|Time)\.(days|hours|minutes|seconds|milliseconds|now|of|from)' | wc -l
prod | xargs grep -l 'Date.now()' | wc -l
prod | xargs grep -o 'new Date()' | wc -l
prod | xargs grep -lE '@oppenheimer/(math|shared/decimal)' | wc -l
prod | xargs grep -hE '^\s*@OnEvent\(' | wc -l
prod | xargs grep -hA1 -E '^\s*@OnEvent\(' | grep -c suppressErrors

ls $A/*/domain/*.errors.ts | cut -d/ -f4 | sort -u | wc -l
prod | xargs grep -nE 'new (NotFound|Forbidden|Unauthorized|BadRequest|Conflict|Http)Exception\(' | wc -l
node -p "require('./apps/api/.dependency-cruiser.cjs').forbidden.length"   # needs pnpm install

# Nullable enums in the OpenAPI document that leave out null
node -p "let n = 0; (function w(x) { if (x && typeof x === 'object') { if (x.nullable && Array.isArray(x.enum) && !x.enum.includes(null)) n++; Object.values(x).forEach(w); } })(require('./apps/api/openapi.json')); n"

# Tests, and duplication
find $A -name '*.spec.ts' | xargs grep -hE 'as unknown as \w+Port\b' | wc -l
specs | xargs grep -hvE '^\s*(\*|//|/\*)' | grep -oE '\bas (unknown as|never\b|any\b)' | wc -l   # not in comments
node scripts/check-duplication.mjs
```

The `kind:` count also lists two kinds the checker raises about the ledger
itself, once each. They are not entries.

**To refresh this page**: merge the target into the branch, run the block, move
the "After" commit, and move each finished row from *pending* to *shipped* with
its pull request. Then check every relative link and heading anchor in the
changed pages: no CI step does. Leave the "Before" column alone.
