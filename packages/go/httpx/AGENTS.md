# @oppenheimer/go-httpx — Agent Instructions

> Read the root [`CLAUDE.md`](../../../CLAUDE.md) first, then
> [`packages/go/README.md`](../README.md) for how the Go modules fit
> together and [`apps/runner/ARCHITECTURE.md`](../../../apps/runner/ARCHITECTURE.md)
> for the hexagon they serve.

## Where things go

- A new middleware is a `Middleware` in its own file, added to the chain where the router is built (`apps/runner/internal/daemon/socket.go`), never inside a handler.
- Handlers return errors; `Recover` and the problem writer render them. Do not write a status code by hand.
- Anything a second service would copy belongs here; anything one service
  owns stays in that service under `internal/`.

## Before pushing

```bash
pnpm --filter @oppenheimer/go-httpx lint    # golangci-lint run ./...
pnpm --filter @oppenheimer/go-httpx test    # go test -count=1 ./...
pnpm --filter @oppenheimer/runner test   # the runner's boundary test still passes
```

## Patterns agents get wrong

- Importing another module's internals instead of its exported type. The
  modules depend on each other only through what they export: `httpx` on
  `core`, the rest on none.
- Hand-writing a JSON error body. Every failure is an RFC 7807 problem
  document from `core/problem`, rendered by the `httpx` router.
- Reaching for a framework. Standard `net/http`, `slog`, interfaces as
  ports and constructor injection are the whole toolkit.

See [`.agents/rules/go.md`](../../../.agents/rules/go.md).
