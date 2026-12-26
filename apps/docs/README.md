# @oppenheimer/docs

The Docusaurus documentation site: getting started, the architecture guides,
the error catalog and deployment. What the root `README.md` and the
per-package docs say in short, this says in full, for a reader who is not in
the editor.

## Running it

```bash
pnpm --filter @oppenheimer/docs dev      # http://localhost:3003
pnpm --filter @oppenheimer/docs build
pnpm --filter @oppenheimer/docs lint
```

## Layout

```
docs/
├── getting-started/     # setup, project structure
├── guide/               # the user guide; the bots read it (pnpm generate:guide)
├── architecture/        # overview, backend, frontend, query keys, analytics, errors, Go
├── deployment/          # tier 1 (VPS), monitoring
├── tooling/             # CLI, MCP
└── errors.md            # the RFC 7807 error catalog, one row per code
sidebars.ts              # the navigation
```

`docs/errors.md` is a contract: a new API error code needs a row here, and
the API's tests read it.

## Depends on / used by

Depends on nothing in the workspace. `apps/api`'s
`error-catalog-coverage.spec.ts` reads `docs/errors.md` and fails if a code is
undocumented.

See [`AGENTS.md`](./AGENTS.md) for the conventions.
