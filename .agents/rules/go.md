---
paths:
  - "apps/runner/**/*"
  - "packages/go/**/*"
  - "go.work"
---

# Go Service Rules

`apps/runner` is the agent on each host: it holds one outbound link to the
control plane and answers its own commands on a Unix socket. It listens on no
TCP port for either. `packages/go/*` is the shared toolkit it is built from,
the Go counterpart of `packages/backend/*`. It is the same hexagon as
`apps/api`, written the way the Go community writes programs, not a port of
NestJS idioms.

## Modules and the workspace

- Every directory under `packages/go/` is its own Go module
  (`github.com/jordiparracrespo/oppenheimer/packages/go/<name>`), listed in the
  root `go.work`. Each module's `go.mod` carries a `require` **and** a
  relative `replace` for every sibling it imports, transitively — `go mod
  tidy` ignores `go.work`, and each module must build without it.
- A shared module never imports an app. Anything a second service could use
  goes to `packages/go`; anything that names hosts or sessions stays in the
  app.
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

- `cmd/<binary>/main.go` only sets up signals and the build's version, and
  calls `command.Main`. `internal/command` is the command line: it parses the
  flags and calls a composition root. Neither wires anything.
- `internal/cli` is the **composition root**. A context wires its own adapters
  in its `module.go` (`Deps`, `New`, `Module`); the root calls `New` (the
  daemon does for `telegram` and `whatsapp`, once per account) and hands one
  context's service to another that needs it.
- What a subcommand does is in `cli`, most often a method on `cli.App`, not in
  `command`. What `runner run` keeps going is `internal/daemon`, which `cli`
  builds from `daemon.Deps` and which never imports `cli`.
- What both read sits under both: `internal/layout` (the paths under
  `~/.oppenheimer`, the single-instance lock, the settings) and
  `internal/localapi` (the bodies on the local socket). None of it goes in a
  context. A context that has an adapter per platform picks it in its
  `module.go`, from a value in its `Deps` (`service.Deps.OS`).
- A bounded context is `internal/<name>/{domain,app,adapters/*,module.go}`.
  `domain` imports nothing but `core/problem` and the pure helpers
  `core/wiretext` and `core/batch`; `app` adds the rest of `core`; adapters
  import their own context, the wire packages (`link`,
  `direct`) and any `packages/go` module. The wire packages import each other
  and a context's `domain`, nothing else. `internal/arch/arch_test.go` fails
  the build on anything else, tests included — add every new context to its
  `contexts` list.
- A new link message is handled in its context, in
  `<ctx>/adapters/linkhandler` (a `link.Route` over a `link.Port`);
  `internal/daemon` registers the route (`link_routes.go`). The ones the
  daemon still takes itself (`link_takes.go`: a session's start and stop, the
  host's update) move out one context at a time; add none there.
- `packages/go/*` is domain-agnostic. If a shared module needs to know about
  sessions, invert it: declare an interface or callback (`ws.Source`) and let
  the app supply it.
- A path that comes from a session, a repository or the control plane is
  resolved with `filepath.EvalSymlinks` and checked against its root after
  resolving, never before: a symlinked command file pointed outside the
  session's worktree.
- A test against a host tool (tmux, git, a shell) states the oldest version
  it supports and passes on it, or skips with that version named.

## Dependency injection

- Constructors take an `Options` struct. The environment is read in
  `internal/config` and handed down. The files that still read it themselves
  are counted in `internal/arch/exceptions_test.go`, which fails on a new one.
- Ports are interfaces declared **next to the use case** (`app/ports.go`),
  not next to the adapter. Adapters assert conformance:
  `var _ app.Repository = (*Repository)(nil)`.
- A nil optional dependency is a nil interface, never a typed nil pointer
  wrapped in one.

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

## Identity and secrets

- The control plane decides who may do what. The runner proves which host it
  is with that host's identity key, and checks no user, API key or scope.
- The runner serves its own `/v1` routes on a local socket and nowhere else
  (`LocalRouter` in `internal/daemon`). They ask for no key: the socket is 0600
  in a 0700 directory, so what a route there does, any process of that user can do.
- On a host, the identity files are 0600 and their directory 0700, written
  atomically (temp file, rename). A key any other account can read is refused,
  not used.
- Nothing downloaded is trusted before it is verified, and nothing that failed
  verification survives on disk. The release-signing key is never in CI, in a
  config file or on a host: only its public half, compiled into the binary.
- A secret is compared with `crypto/subtle.ConstantTimeCompare` and never
  logged.

## HTTP and WebSocket

- Standard `net/http` mux with `METHOD /path/{param}` patterns. No framework;
  `chi` is the only acceptable addition if groups outgrow `httpx.Router`.
- Never set a global write timeout on the server — it kills WebSockets. Bound
  headers (`ReadHeaderTimeout`) and bodies (`httpx.MaxBytes`) instead.
- One goroutine writes to a socket. On the link that is `ws.Pump`, which takes
  its frames from a bounded `Source`; never block a publisher on a slow
  consumer.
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

- The runner reads its own environment and never the root `.env`, which is the
  control plane's: a host has no checkout. Every new variable still gets a note
  in the root `.env.example` under "Runner (apps/runner)".

## Tooling

- `make -C packages/go lint` (golangci-lint, config in the root
  `.golangci.yml`) and `make -C packages/go test` are what CI runs across
  the workspace; `make test-race` is local only (the runners have no C
  compiler). All three must be clean before a push that touches goroutines.
- A doc comment begins with the name of what it sits on.
- Add a dependency only when the standard library cannot do the job, and pin
  it in `go.mod` with `go mod tidy`.
- What the runner knows of one agent is a folder,
  `internal/sessions/adapters/agents/<agent>/`; its `doc.go` says what goes in
  one. It imports the contracts (`transcript/chat`, `transcript/parts`,
  `agenttrust/trust`, `agentmodel/setting`) and never another agent. A shared
  adapter names agents only in its `agents.go`. `internal/arch` fails on a new
  name anywhere else, and the test beside the folders on one with no saved
  examples.
- Agent detection rules are **data**, in that folder's `screen.json` (the
  shell's in `manifest/manifests/shell.json`), not Go.
  A changed spinner is an edit to one, with the `version` bumped.
  Every rule carries a `note` saying why it exists — the test suite fails
  without one, because a regex with no reason is unmaintainable. Anything a
  manifest could be used to attack (the vendor-login allowlist) stays in code:
  manifests are content that will one day arrive over the network.
- Tests of an HTTP or link client run against an `httptest` server
  (`internal/link/link_test.go`); nothing in the Go tests needs Docker.
