# Bun in place of pnpm, Node or Vitest

A measurement note, written on 2026-12-08, after
`oxlint-oxfmt.md`. Bun can stand in for three tools we run:

- the package manager, in place of pnpm 9.15;
- the runtime, in place of Node 22;
- the test runner, in place of Vitest.

Each is measured separately below. The note decides nothing. The script and
the lockfile-migration diff are in `research/spikes/bun/`.

Every number comes from one Linux sandbox with 4 cores, using Bun 1.4.4,
pnpm 9.15.4 and Node 22.23. The installs ran in two `git worktree`s of one
commit, with `--ignore-scripts` on both sides. The other runs used the
repository as checked out.

## 1. Package manager (measured)

| Install | pnpm | Bun |
|---|---|---|
| Empty `node_modules`, packages already in the store or cache | 13.8 s | 0.75–1.0 s |
| Nothing to do (`node_modules` current) | 3.5–3.8 s | 0.1 s |
| Empty cache, packages downloaded | not measured | 21.2 s |

`bun install` reads `pnpm-lock.yaml` and writes `bun.lock`. It copies our
`pnpm.overrides`, `pnpm.patchedDependencies` and `pnpm.packageExtensions` to
the top of `package.json`, and adds `workspaces` from
`pnpm-workspace.yaml`. In the result:

- all four patches in `patches/` are applied;
- React is installed once, at 19.2.3;
- `node_modules` is the same size (3.1 to 3.2 GB);
- Bun installs 2,716 packages where pnpm installs 2,972.

**The tree is not the same.** Under pnpm, tsup resolves its own nested
TypeScript 5.9.3. Under Bun it resolves the root's 6.0.3, which refuses the
design system's `baseUrl` (TS5101), so `@oppenheimer/design-system-web`
does not build. The fix is a pin or a tsconfig line. The point is that the
other 256 packages that resolved differently were not each checked.

**Tests.** The unit tests of `shared`, `frontend-web`, `http-client` and
`cli`, run one package at a time, give identical results on both trees. A
full `turbo run test` fails on both trees in a throwaway worktree, and its
failing files change from run to run. So it compares nothing, and the
remaining packages are not shown equal.

**What a switch costs:**

- 481 files name pnpm (1,551 mentions), led by `scripts/ci/` (`plan.mjs`
  alone has 35), the skills and hooks in `.agents/`, the compose files and
  the docs;
- `pnpm check:singletons` reads `pnpm-lock.yaml`;
- `.npmrc` sets `node-linker=hoisted`;
- Bun runs a dependency's install script only when the dependency is listed
  as trusted. It blocked four here, so each needs a `trustedDependencies`
  entry or a reason to leave it blocked.

## 2. Runtime (measured)

The built API (`apps/api/dist/main.js`) boots and answers under Bun, against
the local stack's Postgres and Redis, with the same environment:

| Runtime | First HTTP answer | Resident memory | 40 health calls, each |
|---|---|---|---|
| Node | 3.4–3.6 s | 374–380 MB | 1.8–2.4 ms |
| Bun | 3.4–3.9 s | 417–470 MB | 2.1–2.8 ms |

Both runtimes logged the same one error at boot: the preview proxy's port
was held by the running stack. Only boot and the health route were
exercised. The runner link's WebSockets, BullMQ workers and anything
past TypeORM's first connection were not. Bun is no faster here and uses
more memory.

Our scripts barely change:

- `check-comments` takes 4.2 s on Node and 3.8 s on Bun;
- `check-frontend-structure` takes 0.32 s on both;
- `check-feature-flags` takes 0.36 s on Node and 0.21 s on Bun;
- `bun test` runs a `node:test` file (10 of 10 pass) but is slower than
  `node --test`: 132 ms against 87 ms.

## 3. Test runner (measured)

Vitest on Bun's runtime (`bun --bun x vitest run`):

- **Node-environment packages** run with the same results, a little faster:
  `shared` takes 2.9 s on Node and 2.8 s on Bun, `cli` 0.98 s and 0.73 s.
- **jsdom packages on the `vmThreads` pool** crash before a test runs
  (`frontend-web`: 50 errors, `e.Bun.version` undefined).

`bun test` in place of Vitest would mean rewriting every spec's runner API
and the render-budget project, so it was not tried.

## 4. Reading

- **The runtime and the test runner gain nothing measurable.** The API is no
  faster and uses about 15 % more memory, and the jsdom suites do not run.
- **The package manager is the only real gain**: about 13 s per fresh
  install and about 4 s per no-op. A new worktree or a cloud session pays
  the fresh install once (inferred: how often those installs happen was not
  counted). The price:
  - a lockfile whose tree differs from today's, by 256 packages;
  - a known build break;
  - 481 files to rewrite;
  - every pnpm-specific check to port.

Do not migrate the runtime or the tests. Switching the package manager is a
`/propose` if install time starts to hurt. Its bar would be a green
`pnpm ci:local --all` and the e2e suites on the Bun tree, with every
dependency that resolves differently accounted for.
