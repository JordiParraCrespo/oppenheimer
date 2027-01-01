# Architecture

The service is a hexagon, the same shape as `apps/api`, expressed in idiomatic
Go: interfaces for ports, constructors for injection, `internal/` for
everything not meant to be imported, a `module.go` in each context that is the
only place its adapters are named, and one composition root that wires the
contexts. Everything domain-agnostic lives in
the shared modules under `packages/go/` (the Go counterpart of
`packages/backend/*`); this app holds only what is specific to it.

```
packages/go/                  shared toolkit, one Go module each (see its README)
  core/problem core/logging   RFC 7807 documents, slog setup and log rotation
  core/crash                  a crash of the process, kept for the next start to tell
  core/wiretext core/batch    text cut as a JS schema counts it, frame-sized batches
  core/atomicfile core/retry  whole-file replacement flushed to disk, backoff between tries
  core/lifecycle              a process's long-lived parts, started in order and stopped in reverse
  httpx/                      router, middleware, JSON, server lifecycle
  ws/                         the one writer of a WebSocket: frames in order, pings beside them
  selfupdate/                 signed manifests, verified downloads, atomic binary swaps
  execx/                      every run-and-collect subprocess: timeout, output, group kill

apps/runner/
cmd/runner/main.go            signals and the build stamp, then command.Main
internal/
  command/                    the command line: one file per command, with its flags, help and action
  cli/                        composition root: every subcommand, and what `runner run` is handed
  daemon/                     `runner run`: the loops, the links, the local socket
  doctor/                     what is wrong with a host and how to put it right
  layout/                     where the runner keeps things on a host, and its settings
  localapi/                   what the commands and the daemon say on the local socket
  desktop/ devices/ host/ pairing/ ports/ service/ sessions/ telegram/ updates/ whatsapp/
                              the host-agent contexts
  link/ direct/               the wire: the control-plane link and the direct path
  config/                     what the runner reads from the shell it was started in
  arch/                       import-boundary, module, exception-list and error-catalog tests
```

The contexts:

| Context | What it owns |
| ------- | ------------ |
| `host` | the inventory: platform (macOS, Debian, Ubuntu), `git`/`tmux`/`claude`, disk, and the conditions that make a host unusable; the folder picker's listing (`fs.list`) |
| `pairing` | the registration token, the Ed25519 host key, `config.json`, the boot JWT every dial is signed with |
| `service` | the launchd agent and the systemd user unit, rendered and controlled |
| `updates` | the policy: channel, safe window, staging, health gate, rollback — on `packages/go/selfupdate`, which holds the mechanics |
| `whatsapp` | the host's one WhatsApp linked device, on whatsmeow (`adapters/whatsmeow`, the only package that may import it, and with three agents' folders the only one that may import the SQLite driver): pairing by QR, the reconnects, the messages that arrive kept in an on-disk outbox until the control plane acks them, sends inside the host's own budget |
| `telegram` | the host's one Telegram bot on the Bot API (`adapters/botapi`, four HTTPS calls on `net/http`, no library): its token checked and kept in the state directory, `getUpdates` long-polled with backoff, the messages that arrive kept in an on-disk outbox until the control plane acks them, sends paced to Telegram's own limits |
| `sessions` | the lifecycle: the work folder (bare stores, session folders and their markers), worktree or folder sessions, the tmux session and its windows, the screen classifier, adoption after a restart, close |
| `ports` | the ports that a session's own processes listen on, reached over the host's loopback for the console's preview |
| `devices` | the simulators and emulators that this host offers its sessions, one for each, reached through Argent |
| `desktop` | the host's own desktop, once its owner shares it (`runner desktop on`): the screen-sharing server on the loopback, and the sign-in to it, which stays on the host |

## Sessions: who changes one, and how it is kept

**One owner per session.** `sessions/app` keeps one `entry` per session, and a
command that changes a session (stop, close, restart, a window) first takes its
turn with `hold`: one command at a time, whether it came from a link, the local
socket, the idle stop or a parent session. What the command writes are edits to
the record as it stands then (`decide`, `changeWindows`), never the copy it read
when it began. No command takes a second session's turn while it holds one.
Reading, attaching and typing take none, and neither do adopting the sessions
at start and ending every terminal of a host (`EndAll`), which must not wait on
a stuck command. A command that ends a session says so before it waits
(`Ending`): a create at work is cut short and left to be finished by a restart,
and an agent's update is not sat out. The link says it as the frame arrives,
ahead of the lane.

**One process changes them.** That is the daemon, which holds
`run/sessions.lock` for as long as it runs. A command typed on the host
(`cli/sessions_holder.go`) asks it over the local socket
(`daemon/socket_lifecycle.go`); with no daemon, it takes the lock, reads the
sessions again (`Reload`) and does the work itself. A command that changes a
session goes through `changeSessions`, never straight to `a.Sessions`. The
daemon's work for such a command is a `hostCommands` one: it outlives the
client, holds an update back, and is cancelled and waited for when the daemon
stops.

**Each session is a file** (`sessions/adapters/state`):
`state/sessions/<id>.json`, with a version and the boot of the machine it was
saved in, which is how a session a reboot ended is told from one whose agent
exited. A change writes that file. The list every earlier version kept,
`state/sessions.json`, is written beside them so that a rollback finds its
sessions; what a rolled back runner wrote there is taken in at the next
start. A field added to `domain.Session` needs nothing here; one that changes
its meaning needs a new `recordVersion` and a reader for the old one.

## What the runner knows of a coding agent

`sessions/adapters/manifest` is the one adapter whose behaviour is **data**:
one JSON manifest per agent (bundled with `go:embed`, overridable from
`~/.oppenheimer/manifests/`) describing what that agent's terminal looks like
in each state. Agents change their screens far more often than we ship a
runner, so those rules must be replaceable without a release — and a manifest
that does not parse is skipped with a reason rather than taken as fatal.

What the runner knows of one coding agent goes in that agent's folder,
`sessions/adapters/agents/<agent>`: its manifest (`screen.json`), its
conversation reader, how its CLI is told a folder is trusted, and saved
examples under `testdata/`. The reader is written to the contract in
`sessions/adapters/transcript/chat`, one small interface per thing an agent can
do, and trust to the one in `sessions/adapters/agenttrust/trust`. The shared
adapters ask for those interfaces and name no agent, but for the one list each
keeps in its `agents.go`. Every agent has its folder, and
`internal/arch/agents_test.go` counts every place outside the folders that
names an agent: a new one raises at most two of the counts, its tool's in
`host/domain/facts.go` and its home's in `cli/agent_homes.go`, and no other
goes up.

Every agent's chat goes tail first: an attach sends the last turns, and the
console asks for the ones before as the reader nears them. A file per
conversation is cut at a turn's opening (`chat.TurnCutter`) and only what is
asked for is read; an agent that keeps its conversations elsewhere follows them
itself (`chat.Follower`) and keeps the earlier turns back
(`Outbox.KeepEarlier`).
`sessions/adapters/transcript/agents_test.go` refuses an agent that does
neither, and `chattest.TailFirst`, in each agent's own test, checks that its
chat is cut and that its pages add up to the whole of it.

## The wire: the link and the direct path

The wire is not written in Go either. Every `*.gen.go` file is generated by
`pnpm --filter @oppenheimer/shared generate` and committed:
`internal/link/protocol.gen.go` (the link's message structs, type names and
constants) from `packages/shared/protocol-schema/protocol.schema.json` by
`packages/shared/scripts/emit-link-protocol.cjs`, and the session-step,
image and launch-catalog tables from their shared sources. Change the Zod in
`packages/shared` and run it, never the generated file: `link/protocol_test.go`
decodes the TypeScript samples strictly into the structs and holds the host's
`Facts` to the schema's `hostFacts`, and CI fails on a committed copy it
would rewrite.

`link` is the one outbound WebSocket (dial, auth, multiplexed streams,
heartbeat, epoch-guarded reconnect) and `direct` the browser's direct path
beside it. Both are **wire packages**, transport rather than contexts: they
carry a context's domain types (the host's `Facts`) and decide nothing. What a
message does belongs to the context it is about. A context takes its own
messages through a `link.Route` in `<ctx>/adapters/linkhandler`, holding the
link only as a `link.Port` (send, fail a command, run on a lane, the daemon's
lifetime). A route is a list of typed takes, `link.On(func(m link.PortOpen)
{…})`: the struct names its own message type, so the two cannot disagree. All
of them, `internal/daemon`'s own (`daemon/link_takes.go`) included, sit in one
`link.Router`, which refuses to start with two takers for one type and answers
a message nobody takes, or one that does not read, with `command.failed`. `host`, the session reads and a bot's `terminal.drive`
(`sessions/adapters/linkhandler`, which takes the host's exec policy as an
injected function, since `host` is another context), the sessions' terminals
(`sessions/adapters/terminal`: the attachments, their direct path, and the
capabilities they name in the hello), `devices`, `ports`, `desktop`,
`telegram` and `whatsapp` are there; the other `daemon/link_<feature>.go`
files move the same way, one context at a time. The desktop app's local
terminal (`daemon/local_attach.go`) stays in `daemon`: it is a WebSocket on the
agent's own Unix socket that pipes one `Sessions.Attach` PTY, with no link,
lane or credit, so it is wiring of that socket rather than a route.

The attachments the relay opens (terminals, port tunnels, device screens)
live in one `link.Streams` table, with the link's epoch, the dials still
running and what arrived before an open, all under one lock; each byte
stream is paced by a `link.FlowWindow` against the protocol's credit window.
The relay's frames and credit belong to no one context: `daemon`'s dispatcher
hands them to whichever stream is open under the id (`link.FrameSink`,
`Streams.Credit`), so no route claims `attachment.credit`.
Whether a terminal's bytes go over the link or its direct channel, and in
what order its two inputs reach the PTY, is a `direct.Path`: the terminal route
only hands it bytes and the channel's events.
A TCP connection carried over the link (a session's port, the host's
desktop) is a `link.Tunnel`; a context opens one through its route and the
table hands it the relay's frames and credit.

The GitHub token that the credential helper hands git is asked of the control
plane over the link, when git first needs it and one for each session and
checkout (`daemon/credentials_broker.go`). It is kept in memory alone. Two
commands run git for no session of the host, `repository.prepare` and the start of
a Claude Code cloud session: each brings the token of its repository, sealed, and
the runner forgets it when the command ends.

## The composition root and the daemon

Two contexts never import each other. Where one needs another — `updates`
restarting the service, `link` reading the host's facts — the consumer
declares a port in its `app` and the composition root supplies the other
context's service as the implementation.

The **composition root** is `internal/cli`: it resolves `~/.oppenheimer`, picks
launchd or systemd by GOOS, wires the contexts, and implements every
subcommand. `internal/command` parses the flags and calls it.

What `runner run` keeps going is `internal/daemon`, which is not a root: `cli`
hands it the contexts it wired (`daemon.Deps`) and it never imports `cli`. It
has two scopes. The machine's is `Daemon`, one for the process. An account's is
`linkHandler`, one per paired account, with that account's link, channels and
commands under way. The commands an agent runs inside a session
(`cli/delegate.go`) reach it over the local socket, and both sides take the
bodies from `internal/localapi`. `internal/layout` holds the paths under
`~/.oppenheimer`, the single-instance lock and the settings, which `cli` and
`daemon` both read.

On a paired host the agent's router is bound to a 0600 Unix socket
(`~/.oppenheimer/run/runner.sock`) rather than a TCP port, because the host
must expose nothing: the same `httpx` router and the same problem documents,
on a different `net.Listener`.

## Layers and the rule between them

| Layer         | May import                                                       | Never imports                    |
| ------------- | ---------------------------------------------------------------- | -------------------------------- |
| `domain`      | `core/problem` (its catalog entries), `core/wiretext`, `core/batch` | anything else                    |
| `app`         | its own `domain`, `core/*`                                       | adapters, other contexts         |
| `adapters`    | its own `app` and `domain`, the wire, any `packages/go` module   | other contexts                   |
| `module.go`   | its own context, the wire, any `packages/go` module              | other contexts                   |
| wire (`link`, `direct`) | each other, a context's `domain`, any `packages/go` module | a context's `app` or adapters |
| `cli`         | everything but an adapter                                        | `command`                        |
| `daemon`      | a context's module, `app` and `domain`, the wire, `doctor`, `layout`, `localapi`, `config`, any `packages/go` module | `cli` |
| `doctor`      | `layout`, a context's `app` and `domain`, any `packages/go` module | `cli`, `daemon`, the wire, any adapter |
| `layout`, `localapi` | a context's `domain` and `app` constants, any `packages/go` module | `cli`, `daemon`, any adapter     |
| `config`      | a context's `domain`, any `packages/go` module                   | anything else of `internal/`     |
| `command`     | `cli`, `daemon`, a context's `domain`, any `packages/go` module | a context's `app` or adapters; only `cmd/runner` imports it |
| `arch`        | everything: it is tests alone                                    | `command`                        |
| `packages/go` | other `packages/go` modules                                      | any app                          |

`internal/arch/arch_test.go` enforces the table. It reads what every
file of `internal/` imports, tests included, and what a `domain` uses of
`net/http` and `path/filepath`, and fails with the offending file and rule. A
test is held to its package's row, except that it may import anything in its
own context (the fakes, the adapters it drives) and any shared module, and one
of `cli` or `daemon` any adapter. From
outside the repository a `domain` and an `app` get no module of somebody
else's, but for `golang.org/x/sync` in an `app`, and a `domain` gets no package of the standard library that is there to
reach a disk, a process, the network or a database: of `net/http` it has the
statuses, of `path/filepath` what works on the text of a path. An `app` may use
the disk, as `host/app` does, and `net`: `ports/app` and `desktop/app` dial the
host's own loopback with a `net.Dialer`, unless they are handed another. It
imports nothing that starts a process, speaks HTTP, mail or TLS, or opens a
database (`leftToAdapters`): an adapter does that, behind a port. A package that no
row is about fails too, such as a context that is missing from `contexts`. The
`confined` table also keeps a third-party module in the one adapter that owns
what it speaks to: whatsmeow in `whatsapp/adapters/whatsmeow`, and
`modernc.org/sqlite` there and in the folders of the agents that keep their
conversations in a database (Antigravity, Hermes, ZCode). An
agent's folder imports the contract and never another agent, and only the
shared adapters that ask the agents import one. It is the
Go equivalent of `apps/api/.dependency-cruiser.cjs` and runs under `pnpm test`.

`internal/arch/modules_test.go` holds the shape of `module.go`, and that
nothing outside a context names its adapters. The linter's `exhaustruct_v5` holds the other half: every
field of a `Deps` is filled in, or is marked `//exhaustruct:optional`, since a
forgotten one is a nil found at run time.

`internal/arch/exceptions_test.go` holds three habits the code is leaving:
reading the environment outside `config`, writing a file by hand instead of
through `core/atomicfile`, and logging through the default logger. Each has a
list of the files that still do it, with how many times. The counts are exact:
a new use fails, and so does an entry the code has outgrown, so a list only
gets shorter. A file that moves takes its line along. A fourth habit, logging
through the package `log`, has no list, because no file does it.
The same test refuses a goroutine that is not started with `core/crash`: a
panic in a bare one ends the runner. Its list is of the files that may start
one by hand, each with the reason.

`internal/arch/siblings_test.go` reads what each Go module imports of
`packages/go`, and fails on a sibling that its `go.mod` (`require` and
`replace`) or its `package.json` does not name.

`internal/arch/catalog_test.go` holds the other public contract: it walks the
same files for `problem.New("CODE"` and fails when a code is registered twice,
is made outside a `domain` or has no row in `apps/docs/docs/errors.md`. cosmos-sdk keeps a registry that
complains when a `(codespace, code)` pair is reused; our catalog is
package-level values with nothing to hook into, so the source is what gets
walked — same guarantee, and it fails before the push rather than in
somebody's client.

## Conventions that replace NestJS machinery

| NestJS                              | Here                                                                  |
| ----------------------------------- | --------------------------------------------------------------------- |
| `@Module` + DI container            | `module.go`: `Deps` is `imports`, `Module` is `exports`, `Module.Route` its controllers on the link; the composition root calls each `New(Deps)` in order |
| `@Injectable` service               | A struct with a `New(opts)` constructor                               |
| Command / query handlers            | Methods on the context's `app.Service` (split into two types when it grows) |
| Repository port + DI token          | An interface in `app/ports.go`; the adapter asserts `var _ app.Repository = (*Repository)(nil)` |
| `AppError` + `AllExceptionsFilter`  | `*problem.Error` returned from handlers; the router writes the document |

## Request lifecycle

The runner's only HTTP is its Unix socket (`daemon/socket.go`), which its own
commands and git's credential helper call: `RequestID → Recover → MaxBytes`,
then the handler. Who may call it is the socket file's mode, 0600.

Handlers are `func(w, r) error`. A returned `*problem.Error` becomes its
document; any other error becomes an opaque 500 whose cause is logged with
the correlation id. Handlers therefore never write error bodies.

## What the daemon runs

Everything `runner run` keeps going is a `lifecycle.Part`, started in order
and stopped in reverse; nothing long-lived starts with a bare `go`. There are
two groups. `Daemon.parts` (`daemon/run.go`) is the machine's: the work folder, the
sessions and their loops, the updates, the links, the local socket.
`Daemon.linkLoop` (`daemon/link.go`) is one account's, and runs inside the first:
its WhatsApp device, its Telegram bot, the commands under way, the resends,
the link. The local socket and the link are critical: the daemon ends without
its socket, and an account's group ends when the console unpairs it. The
whole stop has 15 seconds, because launchd kills the process after 20, and
the log names the part that did not make it.

A job of the runner's own is started with `core/crash` (`Go`, `GoOr`, `GoIn`, `Keep`),
never a bare `go` or a wait group's own, which `internal/arch` refuses: a panic in one goroutine ends
the process, and every session on the host is served by it. What the job was
serving, a terminal, a tunnel or a link, is closed so that whoever used it
starts it again. A runner that stands still instead (`daemon/hang_watch.go`)
ends itself after five minutes, since a service manager restarts only what
ended.

## Accounts: what is the machine's and what is an account's

One runner serves every Oppenheimer account paired on its machine, each as a
host of its own. Each account
has an identity, `~/.oppenheimer/identities/<account>/` (its `config.json`
and 0600 `host.key`), listed in order in `identities.json`, and a link of its
own. What an identity's link sends and accepts is its account's only: every
writer on it reads the account's sessions through one
`sessions/app.AccountSessions` view, and every command that names a session
another account holds is refused before any route sees it
(`daemon.linkHandler.Message`).

Each account's agents keep homes of their own, logins included, except the
one account the machine was first paired with, which keeps the person's own
(`~/.claude`, `~/.codex`) so the logins already there keep working. Which
account that is is written once to `agent-homes.json` and never passes to
another. Every other account's sessions run with each agent's catalog
variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`, `GROK_HOME`, …) pointed at
`identities/<account>/agents/<agent>`, and the readers of those homes (the
transcripts, the trusted folders, `claude --cloud`, Codex cloud) read the
session's account's (`cli/agent_homes.go`, `sessions/app.AccountReaders`).
Which homes a session runs on is decided when it is made and kept with it
(`OwnHomes`): one made before its account had homes of its own keeps the
system homes its agent writes to.
On macOS, Claude Code keys its Keychain item to `CLAUDE_CONFIG_DIR`, so each
account's login is an item of its own; the first account runs with the
variable unset, or its existing item would not be found.

A session's commits are signed as its creator: `session.create` names them
(`gitAuthor`: a name, and an e-mail once verified), the session keeps it,
and its environment sets git's author and committer from it; a child takes
its parent's. A create that names none leaves the machine's git
configuration, as before.

Each module, as the code stands, and whose it is:

| Module | Today | Becomes | Why |
| --- | --- | --- | --- |
| `pairing` | one `config.json` and `host.key` in the runner home | per identity, `identities/<account>/`; the first identity also carries the machine's settings (channel, pin, work folder, preferences) | the key and the boot assertion are what a link authenticates as, one host per account; the settings are the machine's and are handed to the next identity when the first is unpaired |
| `link`, and the link handlers in `daemon` (`link*.go`) | one socket, one `linkHandler` | one each per identity, reconnecting independently | a host removed in one account ends that account's link only |
| `sessions` (and the work folder's layout) | one service; the tenant (`<account>/<workspace>`) already in each worktree session's path | one service for the machine, each session recording the account that created it (`Session.Owner`); each link reads it through its own `AccountSessions` view | tmux, the state file and the refresh loop are the machine's; who a session reports to is the account's |
| `link.Reporter`, `daemon.credentialBroker`, the cloud ledger, `sessions/app.Children` | read the whole runner | the reporter and the broker are per link and refuse a session outside their view; the ledger records each start's account; a child takes its parent's account | an event, a token ask or a cloud status for another account's session would reach the wrong control-plane tenant |
| `telegram`, `whatsapp` | one bot and one device, state under `state/` | per identity: the first identity keeps `state/telegram` and `state/whatsapp`, each other one gets its own under its identity folder | a channel is an account's: its messages belong to that account's bots |
| `ports` (previews) | one reader of the session's listening sockets | shared; a listing or a tunnel names a session, so it is reachable only through that session's account's link (the inbound gate) | the sockets are the machine's, the session is the account's |
| `devices` | one set of simulators and emulators, each held by one session | shared; a device's screen and input name a session, gated the same way | a device is held by one session at a time, which is one account's |
| `desktop`, `direct` | the host's own screen; the browser's direct path | host-level; the direct path proves the identity's own key | the screen and its sharing switch are the machine's, shared by the one person who owns it; a direct path answers for the link it was offered on |
| `host` (inventory, policies for exec, computer, browser and remote control) | gathered and kept once | host-level, reported on every link | the switches are files of the machine, set by its one owner (answers.md, 2026-11-24) whichever account's console turns them |
| a bot's tools and jobs (`host`'s `ToolBridge`, `SweepJobs`) | one link for every turn, and whichever watcher looked first told a job's end | a turn's tools are asked on the link it came on; a job records the account whose turn last ran in its home, and only that account's link settles it and tells of it (one from an older runner takes its home's account, and is any link's until a turn has run there); the time limit and a cancel are the machine's, held by every watcher | another account's control plane does not know the turn or the bot |
| `doctor` | one list of checks, run for whoever asks | a report on a link has what is the machine's, and of links, identities and sessions that account's alone; a session's file that was damaged or cannot be saved is told of without its name. `runner doctor`, which a person on the machine runs, is told everything | the report is shown in that account's console, and a file's name there would tell of another account's session |
| `updates`, `service`, `config`, `arch` | one | host-level, one for the machine | one binary, one service unit, one update channel |
| `daemon`'s local socket and single-instance lock | one | one for the machine; each request is keyed by the account of the session that calls it (`OPPENHEIMER_SESSION`) | a session's own commands act for its account; `runner sessions new --account` names one for a session the host's CLI makes |

## Adding a bounded context

1. `internal/<name>/domain/` — the aggregate with its invariants as methods
   returning sentinel errors, plus `errors.go` with the context's
   `problem.New("<NAME>_00n", status, title)` entries. Document each code on
   the docs site's error reference.
2. `internal/<name>/app/ports.go` — the interfaces the use cases need.
   `service.go` — the use cases; map sentinel domain errors to problems here.
3. `internal/<name>/adapters/<kind>/` — one package per technology. Tests
   use in-memory fakes, so they need nothing external.
4. `internal/<name>/module.go` — `Deps`, `New(Deps)` and `Module`, whose
   exported fields are what the context offers; its zero value is a host that
   offers none. A context the control plane
   drives over the link adds `adapters/linkhandler` and `Module.Route`, which
   returns its `link.Route` and, when something must run for it, its
   `lifecycle.Part`. The root never imports the context's adapters.
5. Add the context name to `contexts` in `internal/arch/arch_test.go`.
6. Wire it in `internal/cli/app.go`.
