<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/logo-dark.svg">
    <img alt="Oppenheimer" src=".github/assets/logo-light.svg" height="64">
  </picture>
</p>

<p align="center">
  <strong>Run coding agents on your machines. Drive them from anywhere.</strong>
</p>

<p align="center">
  <img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-000000?style=for-the-badge&labelColor=000000">
  <img alt="Status: pre-release" src="https://img.shields.io/badge/status-pre--release-000000?style=for-the-badge&labelColor=000000">
  <img alt="Runner: Go" src="https://img.shields.io/badge/runner-Go-000000?style=for-the-badge&logo=go&labelColor=000000">
  <img alt="Node 22" src="https://img.shields.io/badge/node-22-000000?style=for-the-badge&logo=nodedotjs&labelColor=000000">
  <img alt="Built with Turborepo" src="https://img.shields.io/badge/built%20with-turborepo-000000?style=for-the-badge&logo=turborepo&labelColor=000000">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#features">Features</a> ·
  <a href="product/README.md">Product notes</a> ·
  <a href="product/roadmap.md">Roadmap</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/assets/console-dark.png">
    <img alt="The Oppenheimer console: a session's terminal running Claude Code, with the session list beside it" src=".github/assets/console-light.png" width="100%">
  </picture>
</p>

---

Claude Code, Codex and their peers already know how to write code. What they
lack is a **place to work**. Oppenheimer is the open-source control plane that
gives them one: persistent sessions on machines you own, each in its own git
worktree and tmux terminal, streamed to your browser, your phone, your
terminal or another agent.

Start a task on your laptop. Close the lid. Answer the agent from your phone.
Pick it up from another computer. The agent, the terminal and the working tree
are still there.

> [!NOTE]
> Oppenheimer is pre-release and moves fast. What is built, and what is not
> yet, is written down in [`product/design/`](product/design/README.md); the
> order of what comes next is the [roadmap](product/roadmap.md).

## Quick start

You need Node.js 22, pnpm, Go, Docker with Compose, and `gh`. One script
installs what needs no root and tells you what is left:

```bash
scripts/dev/bootstrap.sh     # check and install the toolchain (mise.toml pins it)
cp .env.example .env         # one .env, at the repo root
pnpm docker:dev              # PostgreSQL and Redis
pnpm dev:mvp                 # the API, the console and a runner
```

Open **http://localhost:3000**, create an account, and add this machine as a
host. Then pick a repository, a branch and an agent: a fresh worktree opens
with the agent already running.

| Service | URL |
| --- | --- |
| Console | http://localhost:3000 |
| API | http://localhost:3001 · [Swagger](http://localhost:3001/api/docs) |
| Docs (`pnpm dev`) | http://localhost:3003 |
| Design system (`pnpm dev`) | http://localhost:3002 |

## How it works

```mermaid
flowchart LR
  subgraph You
    B[Browser]
    M[Phone]
    C["opp · MCP · other agents"]
  end
  subgraph CP[Control plane]
    API[NestJS API<br/>identity · sessions · relay]
  end
  subgraph Host[Your machine]
    R[Runner<br/>Go]
    S1[worktree + tmux<br/>Claude Code]
    S2[worktree + tmux<br/>Codex]
  end
  B & M & C -- HTTPS / WebSocket --> API
  R -- one outbound WebSocket --> API
  B -. WebRTC direct path .-> R
  R --- S1 & S2
```

| Part | What it does |
| --- | --- |
| **Runner** | One static Go binary on your Mac or Linux box. Pairs with your workspace, installs itself as a user service, stays on the current signed release, and owns the worktrees, tmux sessions and PTYs. It only ever dials out. |
| **Control plane** | Identity, hosts, sessions, GitHub access, and the relay between you and the runner. It coordinates; the work stays on your machine. |
| **Console** | The browser workspace: create sessions, move between terminals, review, plan. Also as a phone app, a CLI and an MCP server over the same API. |

A session is a **git worktree plus a tmux terminal**, so it survives a closed
tab, a lost Wi-Fi and a runner restart. Keystrokes take a direct WebRTC path
from the browser to the host when one is open, with the relay as the path they
start on and fall back to.

## Features

**Sessions that don't die.** Every session is its own worktree and tmux
session. Run ten agents on one repository without them touching each other's
files, and come back tomorrow to the same screen.

**Every agent you use.** Claude Code, Codex, OpenCode, Grok, Pi, Oh My Pi,
Antigravity, Qwen Code, ZCode, Hermes, Muse and fx, or a blank terminal. Each one's
status (working, waiting on you, done) is read from the agent itself and its
screen.

**Credentials stay home.** Agent logins live on your host. GitHub access uses
short-lived, repository-scoped installation tokens the runner asks for when
git needs one, never written to disk.

**See what the agent built.** A session's dev server opens in its Browser tab,
served through the runner's own link: no tunnel, no open port. iOS simulators
and Android emulators stream into a Simulator tab.

**Review and ship.** Diff, commit, push and open pull requests from the
console, with a Pull requests queue that says whose turn it is.

**An inbox for what needs you.** Sessions waiting on an answer, bot approvals,
pull requests for you and failed runs, one at a time.

**Plan, automate, delegate.** A Plan board where a task starts a session,
automations fired by a schedule or by GitHub and Slack events, and bots that work in
Slack, email, Telegram and WhatsApp, and hand work to agents on your hosts.

**Drive it from anywhere.** The console in a browser, the Expo app on your
phone, `opp` in a terminal or CI, and an MCP server that lets any agent start
and wait on sessions on *another* host.

```bash
opp login
opp sessions run --host mac-studio --repo acme/app "Run the iOS tests; report what fails"
opp sessions wait <id>    # until it is through, or needs you
```

## Repository

A Turborepo + pnpm monorepo. `pnpm dev:mvp` starts the API, the console and
the runner. Launch the desktop window separately after the console starts.

| Path | What it is |
| --- | --- |
| [`apps/api`](apps/api) | NestJS control plane, Domain-Driven Hexagon modules |
| [`apps/web`](apps/web) | The console: Vite, React, TanStack Router and Query |
| [`apps/runner`](apps/runner) | The Go host agent |
| [`apps/docs`](apps/docs) | Docusaurus docs and the error catalog |
| [`apps/mobile`](apps/mobile) | The Expo phone app |
| [`apps/cli`](apps/cli) · [`apps/mcp`](apps/mcp) | `opp` and the MCP server |
| [`apps/desktop`](apps/desktop) | Electron console with local runner access. Start with `pnpm --filter @oppenheimer/desktop start` |
| [`apps/extension`](apps/extension) | A Chrome extension that tells you which of your Claude Code cloud sessions need you |
| [`apps/web-showcase`](apps/web-showcase) | The gallery of the web design system |
| [`packages/`](packages) | Shared schemas and the link protocol, the backend and frontend kits, the design systems, the Go modules |
| [`e2e`](e2e) | Playwright suites against the real stack |

<details>
<summary><strong>Stack</strong></summary>

- **Console:** React, Vite, TanStack Router and Query, Tailwind CSS v4, shadcn/ui, Base UI
- **API:** NestJS, TypeORM, PostgreSQL, Redis, BullMQ, Better Auth
- **Runner:** Go, `net/http`, tmux, WebRTC, signed self-updates
- **Contracts:** Zod, OpenAPI, a generated TypeScript client, RFC 7807 errors
- **Tooling:** pnpm, Turborepo, Biome, Vitest, Testcontainers, Playwright, Changesets

</details>

<details>
<summary><strong>Commands</strong></summary>

```bash
pnpm dev:mvp              # the API, the console and a runner
pnpm dev                  # every app
pnpm build                # build everything
pnpm test                 # unit tests
pnpm test:integration     # integration tests (Docker)
pnpm test:e2e             # Playwright, end to end
pnpm check                # Biome lint and format
pnpm arch                 # architecture boundaries
pnpm ci:local             # CI, on your machine, for what the branch touches
pnpm generate:api-client  # regenerate the client from OpenAPI
```

</details>

## Product thinking, in the open

The reasoning lives beside the code. [`product/`](product/README.md) holds the
research, the design of every area, and each change of direction with its date
([`decisions.md`](product/decisions.md)). Start there to see not only what
Oppenheimer builds, but why.

## Contributing

CI is local: `pnpm ci:local` checks what a branch affects before it is pushed,
and `main` runs everything on a schedule. Commits are conventional, versions
are Changesets. Agents working here read [`AGENTS.md`](AGENTS.md) first; people
can too.

<!-- oppenheimer:begin starter -->
<details>
<summary><strong>Adapting the monorepo</strong></summary>

Oppenheimer started from the Flama full-stack starter. Every app except the
API is optional and can be removed cleanly:

```bash
pnpm starter:prune --list
pnpm starter:prune --without web-showcase,docs
```

Or ask a coding agent to run the `/starter-init` skill. Optional-app references
are tracked in `scripts/starter/features.json`, and `pnpm starter:check` makes
sure pruning leaves no dead configuration or documentation behind.

</details>
<!-- oppenheimer:end starter -->

## License

MIT
