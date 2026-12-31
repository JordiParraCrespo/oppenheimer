---
paths:
  - "apps/api/**/__tests__/**"
  - "apps/api/**/*.spec.ts"
  - "apps/api/vitest*.ts"
  - "packages/backend/**/__tests__/**"
  - "packages/backend/**/*.spec.ts"
---

# Backend Testing Rules

The API and the backend packages test with **Vitest**. A test earns its place
by protecting a behavior, a credible regression or a contract, at the boundary
that owns it; the bar, the junk patterns and the retention rules are
[`test-audit`](../skills/test-audit/SKILL.md). Read its value bar before
adding a test, not only before deleting one. Go tests are `go.md`.

## Where a spec lives

Specs sit beside what they test, in a `__tests__/` directory:

```text
apps/api/src/<module>/
├── __tests__/
│   ├── <aggregate>.entity.spec.ts          # domain
│   ├── <name>.policy.spec.ts               # domain policy
│   └── <module>.integration.spec.ts        # real Postgres/Redis
├── commands/<use-case>/__tests__/<use-case>.command-handler.spec.ts
└── queries/<use-case>/__tests__/<use-case>.query-handler.spec.ts
apps/api/src/__tests__/                     # spans modules: meta specs, schema, correlation ids
packages/backend/<pkg>/src/**/__tests__/*.spec.ts
```

- One handler's spec sits in its slice, whatever it is called. The module's own
  `__tests__/` holds what its slices share, and a spec of one theme that runs
  through several pieces (`sessions/__tests__/session-windows.spec.ts`).
- A unit spec is `<name>.spec.ts`; an integration spec is
  `<name>.integration.spec.ts`. The suffix is what separates them:
  `apps/api/vitest.config.ts` excludes `*.integration.spec.ts`, so
  `pnpm test` never needs Docker, and `vitest.integration.config.ts` runs only
  them. A spec that needs a real binary or the network beyond Docker (the relay
  against the Go runner) is `<name>.e2e.spec.ts`, left out the same way and
  run by `vitest.e2e.config.ts` (`pnpm test:relay-e2e`).
- `apps/api`'s unit specs share one module graph per worker
  (`isolate: false`), because importing Nest, not the tests, is most of the
  suite's time. A spec that calls `vi.mock`/`vi.doMock` is moved to an
  isolated project by `vitest.config.ts` itself, from its source; a module
  mock anywhere else under `src/` stops the run, because the scan could not
  see it. Any other spec that leaves fake timers on, `process.env` changed or
  a global such as `fetch` replaced has it put back and fails, by
  `vitest.shared-guard.ts`: undo it in `afterEach`, or use
  `vi.stubEnv`/`vi.stubGlobal`, which the config undoes.
- A helper a module's specs share is `__tests__/<name>.spec-support.ts`
  beside them (`relay/__tests__/relay-sockets.spec-support.ts`).
- `apps/api` runs with `globals: true` and the SWC plugin, which emits the
  decorator metadata Nest's constructor injection needs; packages import
  `describe`/`it`/`vi` from `vitest`.
- Every spec file opens with a doc comment saying what it proves and, when it
  matters, which other tier covers the rest.

## Tiers

The hexagon exists to make each tier cheap. Put a test in the cheapest tier
that can see the failure.

**Domain specs** are pure: no container, no database, no mocks. They cover
every legal and illegal transition of an aggregate, every value-object
invariant at its edges, and the whole decision table of a policy. Time is
**injected** (the domain method takes `now`), so a domain spec needs no fake
timers. A class that injects `Clock` gets a `FakeClock`, which the spec moves with
`advance`. Fake timers are for code that schedules (`setInterval`, a lease
heartbeat), not for code that reads the clock.

**Handler specs** construct the handler with `new`, over doubles of its
**ports**, never `Test.createTestingModule`. Use the typed fake the
port's owner keeps in `__tests__/*-ports.spec-support.ts`
(`*-collaborators.spec-support.ts` for a class): it takes the answers a test
expects and throws from every other method. A new port gets one, listing every
method, built with `fakeOf` (`src/__tests__/port-fake.spec-support.ts`);
`port-fakes.spec.ts` reads the port's source and fails when a method is missing.
Do not list a port by hand or cast to it: `as unknown as Port` hides a drift
from every check. All of this holds in every spec of the API, integration and e2e
included. `{ id } as unknown as T` and `x as Partial<T> as T` hide as much of an
entity or a client, in any package: build the real one.
`null as unknown as string` tries a state the product is never in: load the row
or call the entity's method that leads there, or widen the parameter's type where
it may be missing. CI type-checks the specs of `apps/api`
(`pnpm --filter @oppenheimer/api typecheck`), and the builds of `ddd` and `core`
include theirs. The other backend packages' builds leave their specs out, and
Vitest strips types, so a spec there can be wrong about a type and pass.

**Adapter specs** are rare, because the integration suite is the adapter's
owner. When one fakes `manager.query`, it returns the **driver's** shape for
that statement (`[rows, affected]` for an `UPDATE`/`DELETE`), or it certifies
the bug (`typeorm.md`).

**Integration specs** run the adapter, or the module, against real
infrastructure started by **testcontainers** (`postgres:16-alpine`,
`redis:7-alpine`), once per run rather than once per file:

- `vitest.integration.config.ts`'s `globalSetup`
  (`src/__tests__/integration-global-setup.ts`) starts one Postgres and one
  Redis, or uses the pair `DB_HOST`/`REDIS_HOST` (with their `_PORT`,
  `_USERNAME`, `_PASSWORD`) already name, and migrates once into a template
  database with `runAllMigrations()` (`src/__tests__/run-migrations.ts`), never
  `synchronize`, so a broken migration fails here and not in production;
- a file takes its own copy of that database and, if it touches Redis, a
  logical Redis database of its own, from `src/__tests__/integration-services.ts`:
  `useTestDatabase()` / `useTestRedis()` point `DB_*` / `REDIS_*` at them for a
  spec that boots the app, `createTestDatabase()` returns the URL for a bare
  `DataSource`, and `createTestDatabase({ empty: true })` is a database with no
  schema, for a spec whose subject is the migrations. Files share nothing
  else, so they run in parallel workers and may truncate, lock or count what
  they like. A Redis db is reserved server-wide (`integration-servers.ts`), so
  two runs on one Redis never share one. Never start a container in a spec;
  what is server-wide in Redis (`CLIENT PAUSE` stalls every client) takes
  `usePrivateRedis()`, a server of the file's own, as
  `session-cache.integration.spec.ts` does;
- the files share one module graph per worker, as the unit specs do, and
  `vitest.integration.shared-guard.ts` fails one that leaves something behind.
  A spec whose imports lead to the auth config, as the app's do, gets a graph of
  its own from `vitest.integration.config.ts`: that config reads `DB_*` once, when
  it is imported. So does one with a module mock;
- prefer a bare `DataSource` over the entities under test, with a real
  `OutboxService`, to booting the application: the app adds Redis and Better
  Auth to what can make the suite red. Boot the app only when the wiring is
  the subject (`correlation-id.integration.spec.ts`);
- a repository that writes SQL of its own owes one, and a new module's
  repository gets one with it: the constraints, the conditional writes and the
  races (two writers, one wins), what a unit double can only claim;
- Docker is required. Where it is unavailable, say the suite did not run;
  never call a change verified on unit tests alone when it touched SQL.

**Seam specs** run a real chain where a bug hides between two pieces that are
each correct: a catalog error through the real `AllExceptionsFilter`, a guard
in front of a real controller. Add one when a defect would be invisible to the
specs on either side.

**Meta specs** (`src/__tests__/`: `error-catalog-coverage`,
`route-policy-coverage`, `migration-timestamps`, …) read source and docs
rather than running it, and turn a forgotten follow-up step into a red build.
Each one asserts first that it found something to check, so a stale pattern
cannot pass by matching nothing.

`Test.createTestingModule` belongs to specs whose subject is the module wiring
(a registration spec such as `queue-registration.spec.ts`), and to the
integration tier.

## Assertions

- **Assert errors by catalog code**:
  `rejects.toMatchObject({ code: 'SESSIONS_010' })`, or
  `toThrow(expect.objectContaining({ code }))` for what is not awaited. Never by
  class or message, nor by nothing: `toThrow()` alone also passes on a mistake in the
  test. Assert `extensions` as the problem document carries them.
- **Follow a value the whole way.** A new field has a spec that sends it through
  the command handler and reads it back, and a new read or delete has one with an
  id from another workspace. An optional field a handler forgets to pass on still
  compiles: delete the line, and a spec must fail.
- **Before review, run `node scripts/review/tests-prove.mjs`** (with `--integration` when you
  changed a repository, or code only an integration spec runs). It breaks each new
  line in memory and lists the breaks no spec noticed. Add the case that fails, or
  say in the pull request why the line cannot matter.
- **Assert the negative half.** A refusal also asserts that nothing was
  written, staged or dispatched (`expect(sessions.save).not.toHaveBeenCalled()`).
- **A conditional write is tested from both sides**: the winner applies and
  stages its events, the loser answers that it lost and stages nothing.
- Builders are local to the spec and derived from production types
  (`Partial<Parameters<typeof WorkSessionEntity.request>[0]>`), so a signature
  change fails the typecheck where specs are compiled (see above). No shared
  mock bags.
- Test names are sentences about behavior ("refuses a second repository with
  SESSIONS_010 and writes nothing"), not method names.
- No test-only production seams: an export, flag, constructor parameter, getter or
  method that only a test uses is a design problem to fix in the owner.
