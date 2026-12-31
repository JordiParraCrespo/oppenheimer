# API refactor decisions

Read this first. [Design](design.md) preserves the 21 December audit, including the 38 module reviews, proposed examples and the original exception ledger. Read section 2 and the affected module entries. Recheck all paths, counts and assumptions at the assigned Git revision. The audit describes an earlier tree.

The original questions about [API](feedback/api.md), [earlier API work](feedback/prev-feedback-api.md), [web](feedback/web.md), [runner](feedback/runner.md) and [scripts](feedback/scripts.md) explain the concerns. Treat them as historical input only. They authorize no extra work or external research.

The assignment defines scope. Current owner rules, public contracts and executable checks govern implementation. The decisions below define the intended direction. If they conflict, keep the current contract, document the gap and ask the coordinator for the compatibility decision. An illustrative filename, library candidate or threshold in the audit is a proposal until adopted. Update this record and the [acceptance criteria](acceptance-criteria.md) together when an agreed rule changes.

## Decisions for implementation and review

| ID | Choice | Where the boundary falls |
| --- | --- | --- |
| D1 | Keep a modular Nest application organized by business capability. | Group commands and queries by use case. Nest directories inside a layer where useful. A Nest submodule owns a provider graph. Use the owner's public query for a required answer and an event for an independently handled fact. Keep atomic work in one transaction. |
| D2 | Map representations at architectural boundaries. | A mapper transforms already loaded values. A policy decides, a resolver loads facts, a renderer writes text and a codec handles cursors. Reuse shared envelope functions. A new mapping alone does not justify a submodule. |
| D3 | Name repositories by business responsibility. | Separate history, execution and queue access when their contracts differ. Preserve scope, ordering and transaction ownership. Bound growing reads at source. Measure both reads and writes before optimizing. |
| D4 | Compose Zod schemas and derive types from runtime catalogs. | Validate unknown input once. Keep parsed types, Swagger and generated clients consistent. Avoid repeated literal unions, speculative abstractions and casts that hide missing checks. Share a utility when the rule and reason to change coincide. |
| D5 | Use Time, Duration and injected clocks. | Sample once for a decision. Use `clock.now().subtract(Duration.days(30))`, on the injected `Clock`, for elapsed time at a system boundary. Calendar days need a zone. Keep monotonic measurement separate. Temporal can be evaluated behind this interface. |
| D6 | Use SafeMath and Money for exact values. | Preserve decimal strings from ingress through arithmetic to output. Keep bounded counts as safe integers. Round once at an explicit scale and mode. Migrate legacy numeric wire fields with readers first and versioned compatibility. Record every lossy boundary that remains. |
| D7 | Keep bot execution reusable in process. | One engine loop, a portable SDK entry point and typed host ports. Nest owns composition. Bots owns policy and configuration. Bots Chat owns orchestration, persistence and delivery. A CLI consumer must be able to run a turn without starting Nest. |
| D8 | Make failures and operations predictable. | Use catalog-backed named errors and stable problem responses. Log typed, bounded fields once at the owner. Keep sensitive data out. Share transport and cache mechanics while retaining provider semantics and tenant isolation. |
| D9 | Enforce uniformity with tests and checks. | Use fresh typed fakes at owner boundaries. No production seam for tests. Pin behavior before changes. Pair an enforceable convention with positive and negative fixtures and align scaffold, rules and documentation. Explain non-obvious intent in comments. |

D2 as it is read today: a policy in `domain/` decides from what it is handed. One in `application/` is the one way several handlers take a step, and may be handed a port (`.agents/rules/nestjs-architecture.md`, "There is no `services/`").
