# @oppenheimer/runner — Agent Instructions

Go service template. Read the root [`CLAUDE.md`](../../CLAUDE.md) first, then
[`ARCHITECTURE.md`](./ARCHITECTURE.md) here. The rules for this app live in
`.agents/rules/go.md`.

## Stack

- Go 1.26, standard `net/http` routing (method + path params), no framework
- The cross-cutting toolkit is `packages/go/*` (problem+json, httpx, auth,
  ws, health, config) — one Go module each, tied together by the root
  `go.work`. Fix a shared concern there, not here; this app owns its config,
  scope catalog, bounded contexts and composition root
- `log/slog` for logging, `coder/websocket` for the socket, `golang-jwt/v5`
  for service tokens. Add a dependency only when the standard library cannot
  do the job
- `golangci-lint` (config in the root `.golangci.yml`); `pnpm test` runs the suite
  and the import-boundary test in `internal/arch`. `make test-race` runs it
  under the race detector, as `pnpm ci:local` does where there is a C compiler
- The Go version is `go.work`'s `toolchain` line, repeated in this `go.mod`
  for the Docker build and nowhere else (`internal/arch/toolchain_test.go`).
  `scripts/runner/release.sh` builds with it, whatever Go is installed

## Commands

```bash
make dev                     # run with the root .env
make test                    # this module; CI runs the whole workspace
make -C ../../packages/go test   # every Go module in go.work
make test-race               # the same under the race detector
make -C ../../packages/go lint   # golangci-lint across the workspace
```
