# @oppenheimer/runner

The host agent from `product/design/runner/runner.md`: one static Go
binary that will own the worktrees, the tmux sessions and the PTY stream on
a host you own. The NestJS API is the control plane; this service is the
thing that runs on the machine.

How it is installed on that machine and how it updates itself afterwards are
`product/design/runner/runner-install-and-update.md`.

**What works today**: a macOS, Debian or Ubuntu machine pairs with a
workspace, installs itself as a user service, keeps itself on the current
signed release (rolling back a version that will not stay up), and runs
sessions — a git worktree plus a tmux session with the agent in window 0,
tabs as further windows, a screen classifier for the sidebar dot, and a close
that pushes the branch and removes the worktree. The agent runs under
`runner pty`, which answers its OSC 7501 probe, so an agent that reports its
own status (Claude Code) is read from that first and the screen second.
Ending a session ends its agent: hung up, given 10 s to save its
conversation, then killed with its process group, and the daemon ends
any agent still running for a closed or stopped session every 5 minutes. An
agent in a session can start, tell and wait on other agents as child
sessions (`runner --skill`), and a session marked kept comes back on its own
after a reboot (`product/research/lessons-from-herdr.md` §4). A session whose
agent has been `done` or `idle` for 2 hours, with nothing attached and nothing
typed into it, is stopped (never closed) to free its processes. Working,
blocked, attached (from the console or a tmux client on the host) and kept
sessions are never stopped this way, nor a child whose parent is live, nor a
parent with a child that is not idle too. `RUNNER_IDLE_STOP` sets the window (`90m`, `4h`)
or turns it `off` (`product/design/runner/runner.md` §5).

`runner run` holds one outbound WebSocket to the control plane: sessions are
driven from the console over it, and the git credential helper answers with
installation tokens the control plane mints on it. `runner sessions …` drives
the same lifecycle from the host itself.

A bot can run one program on the host over the link (`host.exec`,
`product/design/bots/bots.md` §4.2, "Commands on a host"), but only what
`runner exec` allows here: off by default, an allowlist of programs, or
everything. The policy lives in `~/.oppenheimer/exec.json` and is read on every
call. It is written here, or by a bot over the link when the person asked it
to (`host.settings.set`, which writes the browser and computer switches below
too). On a host set to `full` a
bot can also drive a blank-terminal session (`terminal.drive`): type into
it and read its screen back.

A bot can use the host's screen, mouse and keyboard over the link too
(`computer.act`, `product/design/bots/bots.md` §4.2, "Using a computer"), only after `runner
computer on` here: a second switch, in `~/.oppenheimer/computer.json`, off by
default. On a Mac it drives the main
screen through `screencapture` and `osascript` (the runner needs Screen
Recording and Accessibility); on Linux an X display through `xdotool` and
ImageMagick's `import`, starting a virtual one (Xvfb, locked with an `xauth`
key in `~/.Xauthority`) on a host that has none; a Wayland session is
refused. The Mac path has not been run on a Mac yet.

A bot can also drive a browser of its own here (`browser.act`, `product/design/bots/bots.md`
§4.2, "Using a browser"), only after `runner browser on`: a third switch, in
`~/.oppenheimer/browser.json`. The runner starts the host's Chrome, Chromium
or Edge headless, one per bot with a profile under
`~/.oppenheimer/state/browsers/<bot>`, and drives it over the DevTools
protocol on a pipe (no debugging port is opened; downloads are refused): the page is read as elements with refs, and a ref is what a click
or typed text acts on. Each page names its state, and a ref from another
state, or one whose control changed, is refused. For a sign-in the bot
hands the browser over: the same profile opens in a window on the host's
screen until the person closes it. A control that buys, books or sends is
pressed only by a submit, approved on its own card, while the page still
shows what was approved, and reported done only when the confirmation shows.

A bot set to work on its host has a home folder here, and its turns run
there (`product/design/bots/bot-homes.md`). Inside a turn, `opp`, a shim for
`runner bot`, starts jobs that outlive the turn: `opp job start --name <name>
[--publish files/<path>] -- <command>`, then `status`, `logs`, `cancel` and
`list`. The runner runs each job in its own process group, publishes what it
made on success, commits it to the home's history and tells the control
plane, which wakes the bot. At most 4 run at once, each for at most 24 hours.
A turn also has Oppenheimer's tools: the runner registers
`runner mcp --bot <home>` with its Claude Code, and carries each list and
call to the control plane on the turn's own command (`bot.tool.list`,
`bot.tool.call`), where the tool runs. Nothing is called once the turn ends.

The account's "Show sessions in the Claude app" (Settings, Agents, in the
console) makes this host's Claude Code sessions reachable from the Claude app
and claude.ai/code too, through Claude Code's own Remote Control, under the
claude.ai account its `claude` is signed in as: each session's window 0 starts
with `--remote-control <repository>/<slug>` from its next start or restart.
The control plane sends the switch on `host.settings.set` at each hello and
when it changes; the runner keeps it in `~/.oppenheimer/remote-control.json`,
refuses `on` (`REMOTE_001`) when its `claude` has no `--remote-control`, and
`runner remote-control` shows it. Off until the account turns it on.

A session's Simulator tab streams the iOS simulator or Android emulator its
host gives it, through Argent (`product/research/device-streaming.md`). A
host with Argent installed needs no setup: each new session takes one of the
simulators and emulators running at the time, and keeps it for its life.
`RUNNER_DEVICES` names them instead, or turns it `off` (`.env.example`).
A simulator streams every frame at its full resolution, larger than the
link carries, so the runner scales the frame it is about to send to 720
pixels wide (`RUNNER_DEVICE_SCREEN_WIDTH`), and logs any frame that still
does not fit rather than dropping it unseen.

The host's own desktop streams to the console (Settings → Hosts → Desktop,
and a session's Desktop tab) once its owner runs `runner desktop on`: the
runner signs in to the screen-sharing server already on the host's loopback
(macOS Screen Sharing, TigerVNC, x11vnc; `127.0.0.1:5900` unless `--port`)
with a VNC password or a macOS account it keeps on the host, and hands the
browser an RFB stream that asks for none. The browser watches until it takes
control; until then the runner drops its keys, pointer, clipboard and
resizes, and on a Mac tells it where the host's pointer is
(`desktop.pointer`, read with CoreGraphics), which Screen Sharing never
does. The choice lives in `~/.oppenheimer/desktop.json`, is read on every
open, and is never written by the control plane
(`product/research/device-streaming.md`, "A host's desktop").

A host can hold one WhatsApp linked device (`product/design/channels/whatsapp.md`):
it pairs by QR from the console, keeps what arrives in an on-disk outbox
until the control plane acks it, and sends inside the host's own budget (20
a minute, 300 a day). A reply quotes the message it answers when the control
plane names one (`whatsapp.send`'s `replyTo`). A sender or direct chat that
WhatsApp addresses by `@lid` is reported by its phone number whenever the
device knows it, so a bot's owner, named by number, is recognised either way.
So are the people a message @-mentions and the sender of the message it
replies to. On connect, and again when it joins a group, a group is renamed
or its contacts change, the device reports the groups it is in and its
saved contacts (`whatsapp.chats`), so Settings lists them before anyone
writes; someone only seen in a group, with no name the phone saved, is not
reported.

`runner serve` and the `apikeys` context are the template this grew from:
an inbound API-key surface on a TCP port, which is what the container
image runs and what the API talks to today. **Nothing product-shaped
should be built on the key-minting endpoints** — pairing replaces them as
the way this host proves who it is, and they go when the link lands.

## Identity

The runner is the product on a machine you own, so it wears the console's
mark and colours wherever a person meets it.

<p>
  <img src="packaging/macos/AppIcon.png" width="96" alt="The runner's macOS icon: a white fedora on an ink tile">
</p>

- **The mark** is the console's fedora on its ink tile
  (`apps/web/public/favicon.svg`). On macOS it is the app icon of
  `OppenheimerRunner.app` (`packaging/macos/AppIcon.svg`, packed into
  `AppIcon.icns` by `node scripts/runner/app-icon.mjs`), which Login Items,
  Privacy & Security and every permission prompt show. On a terminal it is
  the same hat in six rows of block characters beside the name, at the top of
  `runner help`, `runner status` and the installer.
- **Colour is rationed** the way the design system rations it
  (`packages/frontend/design-system/web`): one blue for what to type or open
  (commands, URLs), green, amber and red only for state, dim for what
  supports a line (paths, details). A 24-bit terminal gets the design
  system's own hues; any other gets the nearest of its sixteen.
- **A state is a dot and a word**, as in the console's sidebar: `● running`,
  `▲ not found`, `✕ not installed`; `error:` is red, `warning:` amber.
- **Only for a person at a terminal.** Piped, redirected, in the service's
  log or a test, every line reads exactly as it would without any of this:
  no escape codes, no mark. `NO_COLOR` or `TERM=dumb` turns it off on a
  terminal; `CLICOLOR_FORCE=1` turns it on without one
  (`internal/cli/look.go`).

| `runner status`, light terminal | dark terminal |
| --- | --- |
| ![runner status on a light terminal](docs/identity/status-light.png) | ![runner status on a dark terminal](docs/identity/status-dark.png) |

## Subcommands

| Command | What it does |
| ------- | ------------ |
| `runner run` | the host agent: single-instance lock, local 0600 Unix socket, update loop. What the service unit starts |
| `runner register --url … [--token-file F\|-] [--workspaces DIR] [--keep-existing] [--account ID] [--allow-container]` (or `runner pair`) | redeems a one-hour registration token (from `--token-file`, `OPPENHEIMER_REGISTRATION_TOKEN` or `--token`): generates a keypair for the token's account, sends the public half with the host's facts, pins the control plane's fingerprint. On a machine other accounts paired it adds this account beside them, a host of its own in it (`identities/<account>/`); the same account again is refused (`PAIR_002`) unless `--force`. `--keep-existing` makes a re-run a repair; `--account` names the token's account so a repeat spends no token. Refuses a machine that looks temporary unless `--allow-container` |
| `runner identities` | the accounts this machine is a host in, the first paired first (it keeps the machine's settings: channel, pin, work folder, preferences) |
| `runner unpair <account> [--yes] [--force]` | removes one account from this machine: revokes its host, erases its identity and its channels, and deletes its folder in the work folder with every checkout in it, after naming each path and asking. Refuses while its sessions run unless `--force`. The machine's other accounts keep their hosts (`PAIR_011` an account not paired here) |
| `runner exec [status]` / `mode off\|allowlist\|full` / `allow <program\|/abs/path\|/abs/glob/*>...` / `deny <entry>...` | what bots may run on this host over `host.exec`: argv with no shell, in `<workspaces>/bots/<bot>` unless they name a folder. Off until set here |
| `runner desktop [status]` / `on [--port N] [--username U] [--password-file F]` / `off` | whether the console may watch and drive this host's screen, through the screen-sharing server on its loopback. Off until set here. `DESKTOP_001` a host that does not share it, `DESKTOP_002` no server answers, `DESKTOP_003` the server refused the credentials, `DESKTOP_004` it asks for a sign-in the runner does not speak |
| `runner workspaces [--set DIR]` | the work folder (where stores and sessions' checkouts live) and why; `--set` moves it for new sessions, refused while any session's folder is still on disk under the old one |
| `runner install [--print]` | writes and starts the launchd agent (macOS) or systemd user unit (Debian, Ubuntu); `--print` shows the unit instead |
| `runner uninstall [--keep-identity] [--force]` | stops the service, revokes the host in every account paired here, erases the identities. Refuses while the runner's sessions run unless `--force`, which ends them (checkouts stay). When the control plane could not unpair the host it says why and how to finish, and exits 7. Never touches the workspaces directory |
| `runner sessions ls\|create\|attach\|window\|restart\|close` | the worktree-plus-tmux lifecycle, from the host itself, through the running daemon; with none running, the command does it. The daemon runs git with the shell's own `SSH_AUTH_SOCK`, `GIT_SSH` and `GIT_SSH_COMMAND`; the agent is the one on the runner's `PATH` and has the runner's environment, not the shell's ssh-agent, as from the console. A session made here lives under the work folder's `local/local/`, and is the first paired account's unless `create --account` names another |
| `runner sessions run\|send\|wait\|report\|children\|keep` | from inside a session, through the running daemon's socket: start a child session with a task, in a worktree of its own cut from the parent's HEAD (`--here` to share the parent's folder, `--repo`, `--base`, `--outlive-parent`, `--quiet`, `--keep`), type a message into an agent, wait for children to settle, report to the parent, list children, keep a session across reboots. `SESS_012` is an agent not up after 30 s, `HOST_012` no daemon on the socket |
| `runner sessions send-file <path> [--caption "line"]` | from inside a session: shows the person a file in the session's chat, an image as a JPEG preview and a text file of 32 KB or less as its text; the file stays on the host (`product/design/sessions/agent-tools.md` §1). With a link it also logs `file.shared` (name, type, size, caption; never the path), and answers a bot's `shared.preview.get` with the image's preview (§7). It answers `transcript.read` too, a page of a session's conversation read off the agent's transcript, as the chat view's entries (§8; `SESS_018` for an agent with no transcript file, OpenCode's and ZCode's). `SESS_013` is a path that is not a readable regular file |
| `runner sessions show <spec.json \| ->` | from inside a session: shows the person a visual in the session's chat, a title and typed blocks (figures, charts, a table, a checklist, progress and more) the console draws with its own charts; the spec is `@oppenheimer/shared/schemas/visual`. The runner checks its shape and refuses one it cannot draw with each fault by its path (`SESS_023`); the entry is kept beside the session's shared files, so the chat follows it the same way. The MCP server offers it as `show_visual` |
| `runner sessions notify "line"` | from inside a session: tells the person a line, at most 500 bytes, which the console's Inbox lists until it is marked done (`product/design/sessions/agent-tools.md` §2). `SESS_014` is a runner with no link to the control plane |
| `runner sessions watch-pr <n> [--repo owner/name] [--off]` | from inside a session: be woken when the pull request's checks finish, it is reviewed or commented on, or it merges; a line is typed in once the agent is at its prompt (`product/design/sessions/agent-tools.md` §3). `SESS_015` is a runner with no link to the control plane |
| `runner sessions wake-in <30m\|2h\|1d> "note"` | from inside a session: be woken then with the note, a minute to seven days away, once the agent is at its prompt; the control plane holds the wake (`product/design/sessions/agent-tools.md` §4). `SESS_015` is a runner with no link to the control plane |
| `runner --skill` | the manual an agent in a session reads for the commands above; every session's note points at it |
| `runner mcp` | the same commands as an MCP server on stdio (`start_session`, `send_to_session`, `list_children`, `wait_for_children`, `report_to_parent`, `notify`, `send_file`, `watch_pull_request`, `wake_in`), which each session's agent is given at launch as `runner mcp --session <id> --socket <path>` (arguments, since Codex does not pass its environment to an MCP server): Claude Code as `--mcp-config`, Codex as a `-c mcp_servers.oppenheimer` override, OpenCode in `OPENCODE_CONFIG_CONTENT`, each beside the person's own servers. Codex is also told where the session note is (`developer_instructions`, after the value of the key the override would replace, the checkout's `.codex/config.toml` or else the person's own) and, like OpenCode, allowed 31 minutes a tool call, for a wait and OpenCode reads it (`instructions`), since neither looks in the session's folder above the checkout (`product/design/sessions/agent-tools.md` §10) |
| `runner pty [--report F] -- CMD` | what window 0 runs the agent under: a PTY of its own that answers OSC 7501's probe, keeps the agent's reports in F and passes every other byte through |
| `runner credential-helper get` | git's credential protocol, answered over the local socket |
| `runner doctor [--json] [--report FILE]` | what is wrong with this host, since when, and what to do about each (`DOCTOR_…`, explained in the docs' `errors.md`). The running daemon answers it (`GET /v1/health`); with none, the command makes the checks it can. Exits 1 when something keeps the host from being used |
| `runner status` | platform, pairing, key fingerprint, service, tools, disk. Exits 0 whenever it can print the table, ready or not: read the lines, not the exit code |
| `runner update [--check\|--force\|--pin V\|--unpin\|--rollback]` | the update policy, by hand |
| `runner agents update` | runs every installed agent CLI's unattended updater now, the round `run` does on its own unless `RUNNER_AGENT_UPDATES=off`. Exits `HOST_009` when one fails |
| `runner agents install <name>` | installs an agent CLI (`claude`, `codex`, `opencode`, `grok`, `pi`, `omp`, `fx`, `muse`, `qwen`) as you, with the catalog's installer and no sudo; a no-op when it is already on `PATH`. A session whose agent is not on `PATH` names this command in its agent's window (as `oppenheimer-runner agents install <name>`, the name a person's shell finds) and opens a shell window beside it; once it is installed, the window starts the agent. `HOST_010` for a name it does not install, `HOST_011` when the installer fails |
| `runner agents ready <command>` | prints where an agent CLI is and exits 0 once it is there and no install or update holds it, 1 otherwise. A session waiting for its missing agent asks this every two seconds before it starts the agent |
| `runner tools [ls]` | every probed tool with its version and path, and for a missing one the line that installs it |
| `runner tools install gh` | GitHub's CLI into `~/.local/bin` (Homebrew on macOS). For `git` and `tmux` it prints the package manager's command and runs nothing |
| `runner selfcheck` | what a staged binary must pass before it is allowed to become the service |
| `runner serve` | the control-plane-facing HTTP service on a TCP port — what the container image runs |

Exit codes are a public contract that scripts branch on: 0 ok, 1 failure,
2 usage, 3 auth, 4 forbidden, 5 not found, 6 unreachable, 7 incomplete
(`uninstall` erased the identity but the control plane still lists the
host: remove it under Settings → Hosts).

## On a host

```
~/.oppenheimer/
  config.json   0600  host id, control plane, pinned fingerprint, channel
  host.key      0600  the Ed25519 key every dial is signed with
  bin/                runner-<version> binaries and the `current` symlink; on
                      macOS runner-<version>.app bundles, the live
                      OppenheimerRunner.app, and `current` pointing into it
  state/              update.json; sessions.json, the copy a rolled back runner reads
  state/sessions/     one file per session
  state/program-status/ each wrapped agent's OSC 7501 report, while its `runner pty` runs
  bin/path/runner     a link to this binary, on every session's PATH
  state/whatsapp/ 0700  whatsapp.db (0600): the WhatsApp linked device's keys and its outbox
  state/telegram/ 0700  bot.json (0600): the Telegram bot's token; state.json (0600): its poll offset and outbox
  manifests/          agent detection rules newer than the bundled ones
  log/                runner.log and runner.err.log, three files of 10 MB each
                      (`.1`, `.2`), and crash-<time>.txt, the last five crashes
  run/                the Unix socket, the single-instance lock
  images/             files pasted into sessions, one directory per session

~/oppenheimer/                                   the work folder (--workspaces, RUNNER_WORKSPACES)
  layout.json                                    {"version": 3}
  <account-id>/.oppenheimer/meta.json            {"kind":"account"}
  <account-id>/<workspace-id>/
    .oppenheimer/meta.json                       {"kind":"workspace","slug":…}
    repos.noindex/<owner>--<repo>.git            a bare store, found by GitHub id (oppenheimer.repo-id)
    repos.noindex/.spares/<owner>--<repo>        the worktree the next create takes
    sessions.noindex/<slug>/.oppenheimer/meta.json  {"kind":"session","id":…}
    sessions.noindex/<slug>/<directory>          the checkout the agent works in
```

Every level above (the root, each account, workspace, `repos.noindex/`,
`sessions.noindex/` and session folder) also carries a `README.md`, which
names what the id-named folder is and lists what it holds (workspaces by
slug; sessions by name, repositories, branch and agent), and an `AGENTS.md`
telling an agent where its checkout is and what not to touch. The runner
rewrites both on every create and close and when it starts; a file at that
path it did not write is left alone.

The layout is `product/design/sessions/session-places.md` §2. The two
directories that hold checkouts end in `.noindex`, which Spotlight skips:
indexing a host's sessions costs it more CPU than the agents use. Every level is
named by an id that never changes, and only a folder whose marker names the
session being closed is ever deleted. A session the CLI makes has no
control-plane ids and uses `local` for both. A **folder session** runs in a
directory that was already on the host — the person's, never written to,
never deleted, its git on the person's own credentials — and closing it only
ends its terminal.

Sessions live in a tmux server on its own socket (`tmux -L oppenheimer`), so
the runner never collides with the user's own tmux and the server outlives
every runner restart, update and rollback. That is why the service units are
written to stop only the runner process.

## Releasing

```bash
scripts/runner/sign-release.sh --keygen release.key       # once, offline
RELEASE_PUBLIC_KEYS=<public key> RELEASE_BASE_URL=https://<host>/releases \
  scripts/runner/release.sh 1.2.3                            # both required
scripts/runner/sign-release.sh dist/runner/stable.json release.key
```

For the dev deployment, the `Release runner` workflow builds on a `runner-v*`
tag, and `scripts/runner/publish-dev.sh <version> <key>` downloads what it
attached, signs the manifest locally and hands those files to
`oppctl publish-release` on the server (`deploy/dev/README.md`, "Runner
releases").

The private key never touches CI. Every binary carries the public half, so a
runner verifies a manifest without asking anyone what to trust.

## What is in the box

| Concern           | Where                                      | How                                                                                      |
| ----------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------- |
| Configuration     | `internal/config` on `packages/go/config`   | Root `.env` outside production, real env vars always win, required secrets fail boot     |
| Persistence       | `internal/*/adapters/postgres` on `packages/go/postgres` | Optional: `RUNNER_DATABASE_URL` swaps the in-memory key store for Postgres |
| Errors            | `packages/go/core/problem`                  | RFC 7807 `application/problem+json`, same members and `type` scheme as the NestJS API    |
| HTTP              | `packages/go/httpx`                         | `net/http` 1.22 routing, middleware groups, error-returning handlers, JSON helpers        |
| Authentication    | `packages/go/auth` + `internal/apikeys`     | API keys (`opr_…`, SHA-256 at rest) and HS256 service tokens; one `Principal` for both   |
| Authorization     | `internal/scopes` on `packages/go/auth/scope` | This service's `resource:read|write` catalog; `write` implies `read`                   |
| WebSocket         | `packages/go/ws`                            | Hub with topic subscriptions, backpressure, ping keepalive, graceful going-away          |
| Health            | `packages/go/health`                        | `/healthz`, `/readyz` with registered checkers, `/health/capabilities`                   |
| Logging           | `packages/go/core/logging`                  | `slog`, JSON in production, one access-log line per request with the correlation id     |
| Architecture test | `internal/arch`                            | Fails the build when an import crosses a hexagon boundary                                |

The cross-cutting rows are shared modules under `packages/go/` (see its
README); this app owns only its config, its scope catalog, its bounded
contexts and the composition root.

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the layer model and the "add a
context" cookbook.

## Run it

```bash
# From the repo root. RUNNER_BOOTSTRAP_API_KEY must be set in the root .env.
pnpm --filter @oppenheimer/runner dev
# or, inside apps/runner
make dev
```

```bash
export KEY=$RUNNER_BOOTSTRAP_API_KEY   # the value from .env

curl -s localhost:3006/healthz
curl -s -H "Authorization: Bearer $KEY" localhost:3006/v1/me

# Mint a narrower key for the NestJS API
curl -s -X POST -H "Authorization: Bearer $KEY" -H 'Content-Type: application/json' \
  -d '{"name":"api","scopes":["events:read"]}' localhost:3006/v1/api-keys
```

The socket at `/v1/ws` takes the same bearer header on the upgrade. Send
`{"type":"subscribe","id":"1","topics":["hosts"]}` and every event a context
publishes on that topic arrives as
`{"type":"event","topic":"hosts","event":"host.online","payload":{…}}`. Every
topic needs `events:read`; a context that owns topics supplies its own
`ws.Authorizer` and the composition root chains it.

## Endpoints

| Method   | Path                      | Scope        | Purpose                                     |
| -------- | ------------------------- | ------------ | ------------------------------------------- |
| `GET`    | `/healthz`, `/readyz`     | none         | Liveness and readiness                      |
| `GET`    | `/health/capabilities`    | none         | Optional features this deployment has on    |
| `GET`    | `/v1/me`                  | any          | The caller's principal and scopes           |
| `POST`   | `/v1/api-keys`            | `keys:write` | Mint a key (scopes ⊆ caller's)              |
| `GET`    | `/v1/api-keys[/{id}]`     | `keys:read`  | Key metadata, never the secret              |
| `DELETE` | `/v1/api-keys/{id}`       | `keys:write` | Revoke immediately                          |
| `POST`   | `/v1/service-tokens`      | `keys:write` | Mint a short-lived JWT for an agent         |
| `GET`    | `/v1/ws`                  | `events:read` per topic | Event stream                     |

Every failure is a problem document; the codes are listed on the docs site's
error reference under "Runner service".

## Credentials

- **Bootstrap key** — `RUNNER_BOOTSTRAP_API_KEY`. Holds every scope, exists
  before anything is issued. Use it once to mint real keys, then keep it in a
  vault.
- **API keys** — `opr_<id>_<secret>`. Only the SHA-256 hash is stored; the
  plaintext is shown once at creation. A key can never carry a scope its
  creator lacks.
- **Service tokens** — HS256 JWTs, on only when `RUNNER_JWT_SECRET` is set
  (`/health/capabilities` lists `service_tokens`). Meant for agents this
  service bootstraps: short TTL, scopes ⊆ the minter's.

The keys live in memory by default. `internal/apikeys/app.Repository` is the
port to implement for Postgres or SQLite; the module takes it as an option.

## Configuration

All variables are documented in the root `.env.example` under "Runner
(apps/runner)". Only `RUNNER_BOOTSTRAP_API_KEY` is required.

## Docker

```bash
docker build -f apps/runner/Dockerfile -t oppenheimer-runner .
docker run --rm -p 3006:3006 -e RUNNER_BOOTSTRAP_API_KEY=… oppenheimer-runner
```

Static binary on a distroless base, non-root, ~10 MB.
