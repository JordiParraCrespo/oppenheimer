# @oppenheimer/api

The NestJS REST API: authentication through Better Auth, organizations and
invitations, users and roles, profiles, API tokens, and the endpoints the
CLI and the MCP server drive. Every response error is an RFC 7807 problem
document; every endpoint carries Swagger decorators and a scope, from which
`@oppenheimer/api-client` is generated.

## Running it

```bash
pnpm docker:dev                       # Postgres + Redis
pnpm --filter @oppenheimer/api dev          # http://localhost:3001, Swagger at /api/docs
pnpm --filter @oppenheimer/api test
pnpm --filter @oppenheimer/api test:integration
pnpm --filter @oppenheimer/api arch         # dependency-cruiser boundaries
pnpm generate:api-client              # after an endpoint changes
```

Configuration is the root `.env`; `.env.example` documents every variable.

## Layout

One Domain-Driven Hexagon module per bounded context under `src/<module>/`:
`domain/`, `database/`, `commands/`, `queries/`, `dtos/`, a mapper and a
module file; `/scaffold-module` produces the skeleton.

| Read | For |
| --- | --- |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md) | the contract: layers, file names, the "add a module" cookbook |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md) | how to work inside it: which file to copy for each kind of change, what checks it, what is not adopted yet |
| [`SCORECARD.md`](./SCORECARD.md) | how far the code is from the contract, measured |

## Depends on / used by

Depends on `@oppenheimer/shared`, `@oppenheimer/auth`, `@oppenheimer/backend-*` and
`@oppenheimer/backend-i18n` (with `@oppenheimer/translations`). Used by every app.
`apps/runner` holds one outbound WebSocket to it (the `relay` and `links`
modules), over which the console drives sessions on a host.

See [`AGENTS.md`](./AGENTS.md) for the conventions.
