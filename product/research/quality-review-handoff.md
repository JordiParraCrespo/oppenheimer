# API and web quality handoff

22 December 2026 · Draft for discussion

**The first web change I recommend is a regression test for the profile draft.** Type a new first name, deliver a background refresh with a different last name, then save. The typed first name must survive, the clean last name must update and the payload must preserve both. Discard must restore the latest saved profile. This is a small example of the wider problem with late responses across the console.

This handoff records the evaluation. Implementation, directory moves, new checks and product decisions require their own changes. The current source, tests and repository instructions govern until those changes land.

## Where to start

| Document | What to use it for |
| --- | --- |
| [Web quality specification](web-quality-spec.md) | All 21 web modules, concrete failures, source examples, React and Expo comparisons, target directory trees, package ownership and acceptance tests. Start with the final assessment. |
| [API quality specification](api-quality-spec.md) | All 38 API modules, the data and write contracts, implementation protocols, portable Bots runtime, documentation plan and structure exceptions. |
| [Database inventory](spikes/quality-review/api-database-review-71badf00c.html) | Historical schema and index evidence across 121 tables, 470 indexes including keys and 220 foreign keys. |
| [Query audit](spikes/quality-review/api-query-audit-71badf00c.html) | Static inventory of 103 repository files, targeted caller review and measurements of three query families. Download either HTML report and open it locally to use its filters. |

The specifications cite [04cacce07](https://github.com/JordiParraCrespo/oppenheimer/tree/04cacce0732ab90f091681d6e2d97af0de90b712). The database reports use [71badf00c](https://github.com/JordiParraCrespo/oppenheimer/tree/71badf00c43a2444f583bb2e87f1661810636656). Preserve those revisions for reproduction. Recheck the relevant path on the intended base before opening a fix. Mark an already resolved item with the change and its regression test.

### Coordinate with existing work

[API integration draft #1425](https://github.com/JordiParraCrespo/oppenheimer/pull/1425) already has an [execution plan](https://github.com/JordiParraCrespo/oppenheimer/blob/2092a284da7232b0c39c86a43ed540a1947de6e1/.agents/skills/refactor/references/plan.md) and [work queue](https://github.com/JordiParraCrespo/oppenheimer/blob/2092a284da7232b0c39c86a43ed540a1947de6e1/.agents/skills/refactor/references/work.json). Check that queue and the live PRs before assigning work. The web milestones below are a separate proposal. This document does not retarget any integration branch.

| Shared dependency | Existing work to check before implementation |
| --- | --- |
| Lists and page metadata | [#1472](https://github.com/JordiParraCrespo/oppenheimer/pull/1472) · Check ordering, partial results, limits and recovery from stale pages against the actual endpoint. |
| Bot execution and display | [#1463](https://github.com/JordiParraCrespo/oppenheimer/pull/1463) · Keep the execution SDK portable. The console owns rendering and interaction. |
| Time, exact amounts and input contracts | [#1469](https://github.com/JordiParraCrespo/oppenheimer/pull/1469), [#1470](https://github.com/JordiParraCrespo/oppenheimer/pull/1470), [#1476](https://github.com/JordiParraCrespo/oppenheimer/pull/1476) · Verify units, precision, nullability and calendar semantics before touching consumers. |
| Boundaries, errors and operations | [#1473](https://github.com/JordiParraCrespo/oppenheimer/pull/1473), [#1466](https://github.com/JordiParraCrespo/oppenheimer/pull/1466), [#1464](https://github.com/JordiParraCrespo/oppenheimer/pull/1464), [#1467](https://github.com/JordiParraCrespo/oppenheimer/pull/1467) · Reconcile the current dependency graph, error codes, logging and architecture guide. |

## Direction from the discussion

- **Uniformity.** Prefer a decision a contributor can verify with a fixture, dependency check or behavior test. Keep exceptions explicit. Use counts to find hard-to-read code. A file length or prop count alone cannot justify splitting it.
- **API.** Keep business ownership visible in the NestJS application. Use explicit module contracts and events for independent reactions. Preserve transaction boundaries. Reserve mappers for representations that change across a boundary. Group private collaborators with their operation. Keep the Bots runtime reusable by another product or CLI without requiring a separate service.
- **Data.** Define complete, paged and deliberately bounded reads. Test writes for retries, ordering, concurrency and partial failure. Compose shared Zod constraints. Keep exact decimal amounts precise across transport and calculation. Distinguish instants, durations and local calendar dates. Use structured logs and reusable test fixtures at owner boundaries.
- **Web.** Pilot direct business modules under src with private collaborators beside each workflow. Use named families such as tables and dialogs when there are multiple distinct views. Keep product operations in consumer, browser behavior in frontend/web and platform-neutral visual contracts in the appropriate design system. Preserve the current features layout until its replacement has passing and failing examples.
- **React.** Keep one coherent interaction in a hook. Use pure functions for deterministic work. Decide related strings and props together. Use QueryState for independent reads. Keep refresh feedback visible across empty and populated results. Treat the effect migration as its own milestone with explicit browser synchronization boundaries.

The sequencing, sizes, directory names and enforcement details below are recommendations. Treat the findings, preferences and implementation choices separately during review.

## Proposed web milestones

Each milestone can span multiple PRs. Keep every behavioral correction separate from file moves. Before changing a shared API, identify the consumers, compatibility path and the smallest rollback.

| ID | Scope and relative size | First deliverable and exit evidence |
| --- | --- | --- |
| 01 | Behavioral corrections · M | Start with Profile. Split Gmail Rename, repository watching, WhatsApp bulk selection, Tasks shortcuts, schedule defaults and calendar identity into owner-specific regressions. Reorder responses and compare rendered state and payloads. |
| 02 | Data consistency · L | Exercise pending, first failure, successful empty, stale empty, populated refresh failure and recovery in Tasks, Sessions, Bots and Artifacts. Check the two gateways. Recover stale pages without replacing a newer filter. |
| 03 | Directory architecture · L | Trace the Automations tables and define public entries. Prove a private row import fails and an embedded runs table still works. Keep existing routes stable. |
| 04 | Package boundaries · L | Classify one product operation, one browser interaction and one visual primitive. Test dependency direction and prevent duplicate mapping. Check the API integration work first. |
| 05 | Automated checks · M | Add passing and failing fixtures for privacy, imports and nested JSX conditionals. Record existing violations and prevent new ones. Remove exceptions as each owner migrates. |
| 06 | Components and hooks · XL | Pilot AiLimits, chart calculations and Bots composer. Verify translated output, error precedence, retries, draft recovery and render counts before accepting an extraction. |
| 07 | Effects · XL | Classify the observed effects. Replace derived state and event-driven work first. Verify cleanup, subscription identity, focus and replay before restricting direct effects. Preserve necessary platform adapters. |
| 08 | Interaction patterns · L | Use Project Editor, the Automations tables and shared confirmations to prove consistent form, dismissal, filtering, bulk and keyboard behavior. Cover both dialog roles, partial failure and out-of-range pages. |
| 09 | Module migration · XXL | Apply the proven rules in the waves below. Give each owner its own reviewable diff. Compare behavior, accessibility, bundle size and render budgets before expanding. |
| 10 | Documentation and verification · L | Publish tested examples and update architecture notes, rules, scaffolds and onboarding together. Repeat authenticated flows, keyboard tests, both themes and narrow and wide layouts. |

**Dependencies.** Address 01 and 02 in small independent fixes. Design 03 and 04 together, then enforce the demonstrated contracts in 05. Work on 06–08 can overlap when owners are distinct. Validate the pilots before repeating them in 09. Capture examples throughout and close with 10.

### Migration waves for all 21 modules

| Wave | Modules | What the wave proves |
| --- | --- | --- |
| A | Analytics, Automations, Projects | Readable projections, reusable table boundaries and an editor opened from multiple places. Reuse earlier pilots. |
| B | Profile, Auth, Organizations, Public, Release | Draft preservation, small modules and simple route composition without empty folders. |
| C | Hosts, Installations, Cloud Agents, Mail, Telegram, WhatsApp | External connection states, partial reads, pending writes and gateway eligibility. |
| D | Artifacts, Calendar, Pull Requests, Tasks, Inbox | Stable identity, local dates, rapid toggles, keyboard scope, selection and pagination. |
| E | Bots | Plan composer, transcript, events, settings and tools separately. Keep product-specific actions outside shared chat primitives. |
| F | Sessions | Separate terminal lifecycle, chat history and replay, connection recovery and navigation. Verify long-running sessions and typing latency. |

### What each implementation PR should carry

1. Name the owner, current base SHA, relevant existing work and exact user action. Record whether the issue still reproduces.
2. Start a bug fix with a failing regression. For an architecture change show a passing example and a rejected dependency. For performance claims capture the same workload before and after.
3. Identify the interface or behavior that must stay stable. Keep mechanical moves reversible independently of logic changes.
4. Include the focused checks, local CI report and relevant screenshots or traces. Update the owning documentation when the pattern is proven.

**Limits of the evidence.** The web review recorded 2,669 passing tests across the app, browser kit and consumer at the reviewed revision. Temporary probes demonstrated existing failures and were removed. Recreate them as durable regression tests with each fix. Authenticated browser coverage, production frequency and latency remain unmeasured. The API specification records the original dependency workarounds. The database experiments used isolated workloads. A complete audit of every package, runner and client remains outside this handoff.
