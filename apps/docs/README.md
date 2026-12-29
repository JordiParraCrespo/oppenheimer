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

`docs/errors.md` is a contract: a new error code of the API or the runner needs
a row here.

## Depends on / used by

Depends on nothing in the workspace. `apps/api`'s
`error-catalog-coverage.spec.ts` and `apps/runner`'s
`internal/arch/catalog_test.go` read `docs/errors.md` and fail if a code of
theirs is undocumented.

See [`AGENTS.md`](./AGENTS.md) for the conventions.
