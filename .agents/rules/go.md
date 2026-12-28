---
paths:
  - "apps/runner/**/*"
  - "packages/go/**/*"
  - "go.work"
---

# Go Service Rules

`apps/runner` is the Go template for services the NestJS API delegates to,
and `packages/go/*` is the shared toolkit it is built from — the Go
counterpart of `packages/backend/*`. It is the same hexagon as `apps/api`,
written the way the Go community writes services — not a port of NestJS
idioms.

## Modules and the workspace

- Every directory under `packages/go/` is its own Go module
  (`github.com/jordiparracrespo/oppenheimer/packages/go/<name>`), listed in the
  root `go.work`. Each module's `go.mod` carries a `require` **and** a
  relative `replace` for every sibling it imports, transitively — `go mod
  tidy` ignores `go.work`, and the Docker build must work without it.
- A shared module never imports an app. Anything a second service could use
  goes to `packages/go`; anything that names hosts, sessions, keys or this service's
  scopes stays in the app.
- Each module has a `package.json` (`@oppenheimer/go-<name>`) whose scripts call
  `go` directly (the CI runners have no `make`), and declares the sibling
  modules it imports as `workspace:*` devDependencies. That declaration is
  the Turborepo graph: without it `--affected` and `^build` do not see the
  edge. New module ⇒ `go.work`, `package.json`, `pnpm install`.
  `internal/arch/siblings_test.go` fails on a sibling that either file leaves out.
- The repo root is not a module: use
  `go test github.com/jordiparracrespo/oppenheimer/...` or
  `make -C packages/go <target>`, never `./...` from the root.

## Layout and boundaries

- `cmd/<binary>/main.go` has the signals and the build stamp, and hands them to one
  package. In the runner that is `internal/command`: a file for each command, with
  its flags and its help. `serve.go` there loads the config, builds the logger and
  calls `server.New`. Neither wires anything.
- `internal/server` is the **composition root** of `runner serve`, and
  `internal/cli` is the composition root of the host agent's subcommands:
  those two are the only packages that name concrete adapters. A context's
  `module.go` may pick its own defaults.
- What a subcommand does is in its context's `app`. `internal/cli` calls that
  and prints the answer, in a method of `cli.App`, or of `cli.Delegation` for what
  an agent runs inside a session. The command's file in `internal/command` reads
  the flags and calls that method, with no logic of its own. Anything a
  second entry point would need (the `~/.oppenheimer` layout, which init
  system this platform uses) lives in `internal/cli`, not in a context.
- A bounded context is `internal/<name>/{domain,app,adapters/*,module.go}`.
  `domain` imports nothing but `core/problem`, `auth/scope`, the pure helpers
  `core/wiretext` and `core/batch`, and the app's `scopes`; `app` adds `auth`
  and `core`; adapters import their own context, the wire packages (`link`,
  `direct`) and any `packages/go` module. The wire packages import each other
  and a context's `domain`, nothing else. `internal/arch/arch_test.go` fails
  the build on anything else, tests included — add every new context to its
  `contexts` list.
- A context's link messages are handled in the context, in
  `<ctx>/adapters/linkhandler` (a `link.Route` over a `link.Port`), not in
  `internal/cli`, which only builds and registers the route.
- `packages/go/*` is domain-agnostic. If a shared module needs to know about
  sessions or keys, invert it: declare an interface or callback (`ws.Authorizer`,
  `auth.Verifier`) and let the context supply it.
- A path that comes from a session, a repository or the control plane is
  resolved with `filepath.EvalSymlinks` and checked against its root after
  resolving, never before: a symlinked command file pointed outside the
  session's worktree.
- A test against a host tool (tmux, git, a shell) states the oldest version
  it supports and passes on it, or skips with that version named.

## Dependency injection

- Constructors take an `Options` struct; nothing reads globals or `os.Getenv`
  outside `internal/config`.
- Ports are interfaces declared **next to the use case** (`app/ports.go`),
  not next to the adapter. Adapters assert conformance:
  `var _ app.Repository = (*Repository)(nil)`.
- A nil optional dependency is a nil interface, never a typed nil pointer
  wrapped in one (see `internal/server` around the JWT issuer).

## Errors

- Handlers are `httpx.HandlerFunc` and **return** errors; they never write
  error bodies. The router renders `*problem.Error` as `application/problem+json`
  and everything else as an opaque 500 logged with the correlation id.
- Catalog entries are package-level `problem.New("<CTX>_00n", status, title)`
  values in `<ctx>/domain`, in `errors.go` or beside the type they are about.
  `title` is stable; per-request text goes through `WithDetail`. Every code gets a
  row under "Runner service" in
  `apps/docs/docs/errors.md` — `internal/arch/catalog_test.go` fails the build
  when a code is reused or undocumented, so neither is a review-time catch.
- Domain methods return sentinel `errors.New` values or typed errors; the
  **use case** maps them to problems. The domain takes `net/http` for the status of
  a catalog entry and for nothing else.
- Wrap with `%w`, compare with `errors.Is`/`errors.As`. `golangci-lint`'s
  `errorlint` enforces it.

## Authentication and scopes

- Every `/v1` route of `runner serve` sits behind `auth.Authenticate`. A scope is
  checked by `auth.RequireScopes` on a router group, or by the WebSocket's
  `Authorizer` for a topic (`authorizeEvents`), never by an `if` in a handler.
- The host agent serves its own `/v1` routes on a local socket and nowhere else
  (`localRouter` in `internal/cli`). They ask for no key: the socket is 0600 in a
  0700 directory, so what a route there does, any process of that user can do.
- New resources get scopes in the app's `internal/scopes` catalog
  (`resource:read|write`; `write` implies `read`); the grammar and `Set`
  live in `packages/go/auth/scope` and are never redefined per service. Keys and tokens can only carry scopes their minter
  holds — keep that check in the use case.
- On a host, the identity files are 0600 and their directory 0700, written
  atomically (temp file, rename). A key any other account can read is refused,
  not used.
- Nothing downloaded is trusted before it is verified, and nothing that failed
  verification survives on disk. The release-signing key is never in CI, in a
  config file or on a host: only its public half, compiled into the binary.
- Secrets are compared with `crypto/subtle.ConstantTimeCompare`, stored as
  SHA-256 (they are 256-bit random, not passwords), and never logged. A
  verifier reports one `ErrInvalidCredential`; the reason is for the log.

## HTTP and WebSocket

- Standard `net/http` mux with `METHOD /path/{param}` patterns. No framework;
  `chi` is the only acceptable addition if groups outgrow `httpx.Router`.
- Never set a global write timeout on the server — it kills WebSockets. Bound
  headers (`ReadHeaderTimeout`) and bodies (`httpx.MaxBytes`) instead.
- One goroutine writes to a socket. Publishers enqueue on a bounded channel
  and a full channel closes the client (`ws/conn.go`); never block a publisher
  on a slow consumer.
- Long-lived work takes a `context.Context` and stops when it is cancelled;
  stopping a session is a context cancellation, not a flag the loop polls.
- **Everything a hello or a heartbeat collects has a time limit**, a file it reads
  included. The beat is built in line, so one slow reading holds it and the host
  looks gone. A command takes `probeTimeout`, as in
  `internal/host/adapters/system/machine_darwin.go`. A call that takes no context
  (a sysfs read, `statfs`) runs in a goroutine, one at a time, that the beat stops
  waiting for. A reading that fails or is late is left out, and only that one.
  `machine_linux.go` and `disk.go` still read without a limit: do not copy them.

## Config and environment

- The root `.env` is the only env file. `internal/config` loads it outside
  production and never overwrites a real variable. Every new variable gets a
  note in the root `.env.example` under "Runner (apps/runner)".
- Required secrets fail `config.Parse` with every problem listed at once.
  Optional capabilities are nil pointers (`cfg.JWT == nil`), reported by
  `/health/capabilities`, never sentinel strings.

## Tooling

- `make -C packages/go lint` (golangci-lint, config in the root
  `.golangci.yml`) and `make -C packages/go test` are what CI runs across
  the workspace; `make test-race` is local only (the runners have no C
  compiler). All three must be clean before a push that touches goroutines.
- A doc comment begins with the name of what it sits on.
- Add a dependency only when the standard library cannot do the job, and pin
  it in `go.mod` with `go mod tidy`.
- Agent detection rules are **data**, not Go. A new agent's are `screen.json` in
  its folder, `internal/sessions/adapters/agents/<agent>/`, listed in
  `manifest/agents.go`; an agent that has not moved there yet has
  `manifest/manifests/<agent>.json`. A changed spinner is an edit to that file,
  with the `version` bumped. Every rule carries a `note` saying why it exists: the
  test suite fails without one, because a regex with no reason is unmaintainable. Anything a
  manifest could be used to attack (the vendor-login allowlist) stays in code:
  manifests are content that will one day arrive over the network.
- Tests use `httptest` end to end (`internal/server/server_test.go`) and the
  in-memory adapters; nothing in `pnpm test` needs Docker.
