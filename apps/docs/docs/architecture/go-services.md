---
sidebar_position: 7
---

# Go services

The product backend is NestJS and stays that way. Go is for the one program
where Node is the wrong tool: a static binary with no runtime, installed on a
machine you own, that keeps terminals and processes running there. That is
`apps/runner`, the host agent.

It opens no port. It dials out to the API over one WebSocket and holds it
open, and answers its own commands on a Unix socket only
your account can read.

## Same hexagon, idiomatic Go

The layer model mirrors `apps/api`; the machinery does not. Go has no
decorators and needs no DI container, so the same boundaries are expressed
with interfaces, constructors and package visibility:

| Concern              | NestJS (`apps/api`)                  | Go (`apps/runner`)                                   |
| -------------------- | ------------------------------------ | ---------------------------------------------------- |
| Module               | `@Module` + providers                | `internal/<ctx>/module.go` with `Deps` and `New`     |
| Port                 | Abstract class + DI token            | Interface in `app/ports.go`                          |
| Adapter              | `@Injectable` bound to the token     | Struct asserting `var _ app.Port = (*Adapter)(nil)`  |
| Wiring               | Nest resolves the graph              | `internal/cli` calls every constructor               |
| Errors               | `AppError` + `AllExceptionsFilter`   | `*problem.Error` returned from handlers              |
| Boundary enforcement | dependency-cruiser                   | `internal/arch/arch_test.go`                         |

## Shared modules, the Go `packages/backend`

Everything domain-agnostic lives in `packages/go/*`, one Go module per
concern, tied together by a `go.work` at the repo root:

| Module       | Turborepo name               | Provides                                                       |
| ------------ | ---------------------------- | -------------------------------------------------------------- |
| `core`       | `@oppenheimer/go-core`       | RFC 7807 documents, slog setup, start and stop order, retries  |
| `httpx`      | `@oppenheimer/go-httpx`      | Router with a middleware stack, JSON helpers, server           |
| `ws`         | `@oppenheimer/go-ws`         | The one writer of a WebSocket, with keepalive                  |
| `selfupdate` | `@oppenheimer/go-selfupdate` | Signed release manifests, verified downloads, binary swaps     |
| `execx`      | `@oppenheimer/go-execx`      | Running a command to completion, bounded and killed as a group |

Each module has a `package.json` whose scripts call `go` directly and which
declares the sibling modules it imports as workspace dependencies. That is
what lets Turborepo order builds, run `--affected` and invalidate caches
correctly: a change in `core` re-runs everything above it while `ws` stays
cached. Every module also carries relative `replace` directives so it builds
and tidies on its own.

## Errors

The runner answers with the same RFC 7807 documents the API produces (from
`packages/go/core/problem`); its catalog is on the
[error reference](../errors.md#runner-service).

## Choosing libraries

The standard library is the framework. Since Go 1.22 `net/http` routes by
method and path parameter, which removed the reason to reach for Gin, Echo,
Fiber or Gorilla's mux. Add a dependency only when the standard library cannot
do the job.

## Running and building

```bash
pnpm --filter @oppenheimer/runner build         # apps/runner/dist/runner
pnpm turbo run test --filter='./packages/go/*'  # the shared modules
make -C packages/go test                        # every Go module in go.work
```

CI runs `go vet`, `golangci-lint` and the tests across the whole workspace
in a dedicated job, under the race detector where there is a C compiler, scans
for known vulnerabilities on the full run, and builds the Go packages through
Turborepo like the Node ones. See `apps/runner/ARCHITECTURE.md` for the "add a
bounded context" cookbook.
