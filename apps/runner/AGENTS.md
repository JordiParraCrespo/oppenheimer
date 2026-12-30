# @oppenheimer/runner — Agent Instructions

The Go host agent. Read the root [`CLAUDE.md`](../../CLAUDE.md) first, then
[`ARCHITECTURE.md`](./ARCHITECTURE.md) here. The rules for this app live in
`.agents/rules/go.md`.

## Stack

- Go 1.26, standard `net/http` routing (method + path params), no framework
- The cross-cutting toolkit is `packages/go/*` (problem+json, httpx, ws,
  selfupdate, execx) — one Go module each, tied together by the root
  `go.work`. Fix a shared concern there, not here; this app owns its bounded
  contexts and composition root
- `log/slog` for logging, `coder/websocket` for the link, `golang-jwt/v5`
  for the token each dial is signed with. Add a dependency only when the standard library cannot
  do the job
- `golangci-lint` (config in the root `.golangci.yml`); `pnpm test` runs the suite
  and the import-boundary test in `internal/arch`. `make test-race` runs it
  under the race detector, as `pnpm ci:local` does where there is a C compiler
- The Go version is `go.work`'s `toolchain` line, repeated in this `go.mod`
  for a build without the workspace and nowhere else (`internal/arch/toolchain_test.go`).
  `scripts/runner/release.sh` builds with it, whatever Go is installed

## Commands

```bash
make test                    # this module; CI runs the whole workspace
make -C ../../packages/go test   # every Go module in go.work
make test-race               # the same under the race detector
make -C ../../packages/go lint   # golangci-lint across the workspace
```
