# @oppenheimer/tsconfig — Agent Instructions

Shared TypeScript configuration presets extended by every app and package.

> Read the root [`CLAUDE.md`](../../CLAUDE.md) first.

## Contents

```
tsconfig.base.json      # shared compiler options every other preset extends
tsconfig.library.json   # library packages a bundler reads (frontend/*)
tsconfig.node.json      # CommonJS packages Node runs (backend/*, shared, cli, mcp, …)
tsconfig.nestjs.json    # apps/api
tsconfig.nextjs.json    # Next.js apps (showcases)
tsc-native.mjs          # TypeScript 7's compiler, for packages whose `typescript` is 6
vite-chunks.mjs         # Rollup manualChunks for the Vite SPA
vitest-frontend.mjs     # shared Vitest project config for the frontend apps/kits
vitest-shared-world.mjs # what specs sharing a module graph must leave as they found it
vitest-module-mock.mjs  # the calls that keep a spec out of a shared module graph
vitest-logic-guard.mjs  # the setup file of the frontend's specs that share one
```

Consumers reference the tsconfigs via
`"extends": "@oppenheimer/tsconfig/tsconfig.*.json"` in their own `tsconfig.json`, and
`vite-chunks.mjs` via `import { vendorChunks } from '@oppenheimer/tsconfig/vite-chunks.mjs'`
in `vite.config.ts` (typed by the `.d.mts` beside it). It lives here rather than
in `apps/web` so that any Vite SPA in the repo chunks the same dependency set
the same way.

## When modifying

- Changes here affect **every** consumer's compilation. Prefer additive,
  well-considered changes and verify a representative app/package still builds
  and type-checks.
- Match the preset to the runtime target (library vs NestJS vs Next.js) rather
  than adding per-app overrides upstream.
- A new rule in `depcruise/` needs a breach in the `leaky` fixture of its
  configuration and a line in `depcruise/package-rules.test.mjs`, which fails
  without one. A rule for the console's modules (`moduleRules` in
  `frontend-app.cjs`) has its case in `scripts/checks/frontend/structure/module-boundaries.test.mjs`
  instead, which fails without one too.

The dependency-cruiser factories in `depcruise/` are described in [`.agents/rules/frontend-architecture.md`](../../.agents/rules/frontend-architecture.md),
except `backend-package.cjs`, which is [`.agents/rules/backend-packages.md`](../../.agents/rules/backend-packages.md) ("Imports"),
`shared-package.cjs`, which is [`packages/shared/AGENTS.md`](../shared/AGENTS.md) ("Layout"), and
`portable-package.cjs` (`agents-sdk`, `evals-sdk`), which its own comment describes.
`api-modules.cjs` is no factory: it says what a module of the API is ([`apps/api/ARCHITECTURE.md`](../../apps/api/ARCHITECTURE.md), "The module contract").
