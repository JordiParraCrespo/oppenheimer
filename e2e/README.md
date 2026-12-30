# @oppenheimer/e2e

End-to-end coverage for authentication, driven by Playwright against a running
stack. Two projects share one runner:

- **`api`** — drives the Better Auth endpoints and the REST routes behind them
  with `request` only, so it needs no browser.
- **`web`** — drives `apps/web` in Chromium, exercising the same journeys
  through the UI a user actually sees.

## Where it runs

`pnpm ci:local` runs the **`api` project** before a branch is pushed, when the
branch changes the API, a package the API is built from, or this one
(`scripts/ci/plan.mjs`). The `services` job starts Postgres, Redis and the
stubs, runs the migrations and starts the API the commit builds, and the `e2e`
job then runs `e2e:api`. The scheduled workflow does the same on `main` every
four hours. No browser is involved, so neither needs one.

The **`web` project passes but is not a CI row yet.** Run
`pnpm --filter @oppenheimer/e2e e2e:web` locally when you touch the browser
journeys. Adding it to `scripts/ci/plan.mjs` is a separate CI decision: the
scheduled workflow would need a Chromium.

The **`terminal` project** needs Chromium and nothing else: no stack. It is the
console's session terminal on a fake host whose echo the test holds back
(`tests/terminal/page/`), and it checks what typing ahead of a slow host looks
like. Each case photographs the screen with the predicted keys drawn, lets the
echo go, and photographs it again once the echo has landed and again after any
unconfirmed guess would have expired. All three must be the same picture:
nothing may move or spring back, neither the letters nor the caret. It runs
both renderers, four pixel ratios, several installed faces served under a name
the terminal's font stack asks for, and both ways an agent shows its cursor (a
visible caret, or Ink's inverse cell). One more case counts the cursors in
every painted frame while twenty keys are typed: exactly one, always, so the
cursor never blinks out as each echo hands it back to the terminal. The one thing it cannot see is the WebGL
renderer above 1x, which headless Chromium draws blank;
`apps/web/src/sessions/__tests__/typeahead-webgl-baseline.spec.ts`
holds the rule there. It also clicks a URL the terminal printed, with the
mouse reported as tmux's `mouse on` asks, and expects a new tab
(`links.spec.ts`). Run it after any change to the session terminal, the
typeahead or the terminal's font and cursor:
`pnpm --filter @oppenheimer/e2e e2e:terminal`.

The **`screens` project** is not a test: it is the camera for a pull request
that changes what the console looks like. With the stack up `--web`, it signs
in as a fresh account and photographs every route `SCREENS` names, light and
dark, into `.screenshots/` (git-ignored) with a `manifest.json` naming the
commit. It only exists when `SCREENS` is set, so no other run selects it.
The `local-stack` skill's "Show a visual change" step is how it is used:

```bash
pnpm screens --phone /sessions anon:/login   # from the root: scripts/stack/screens.mjs
```

## The two stubs, and what they are for

Three of the console's surfaces talk to something this repository does not own,
and a deployment here has none of them — so `support/` carries a stand-in for each,
and the API is pointed at them when the stack is started. **Nothing else in a
run is faked**: the browser, the console, the API's guards, its Zod pipe, its
problem-document filter and its Postgres are all the real ones.

| Stub | Stands in for | Pointed at by | Why it cannot be real |
| --- | --- | --- | --- |
| `support/github-stub.ts` | GitHub's REST API | `GITHUB_APP_API_URL`, `GITHUB_APP_OAUTH_URL` | Repositories and branches are answered live through a GitHub App installation. Without an App, `POST /sessions` cannot validate a repository and New session has nothing to pick |
| `support/namer-stub.ts` | The model that names a session | `LLM_BASE_URL` | The namer asks the deployment's LLM, here as an `openai-compatible` server (Groq, vLLM, a local Ollama). Its stub answers a title derived from the prompt it was given, so a request carrying the wrong text fails visibly |
| `support/cursor-stub.ts` | Cursor's Cloud Agents API | `CLOUD_AGENTS_CURSOR_API_URL` | A cloud agent runs on a person's own Cursor key and bills their plan. The stub takes any key starting `crsr_stub_`, refuses others with Cursor's 401, and plays each run out on its own clock (starting, running, finished with a pushed branch) |

All three run before the API, because the API reads their URLs at boot — and the
configuration that points it at them is generated rather than committed, since
it includes a GitHub App key and a control-plane signing key. These lines are for
the test stack alone: they switch the sign-in limit off and let a client name its own
address, so take them out of a `.env` that anything else will read.

```bash
node --experimental-strip-types e2e/support/stub-env.ts >> .env   # keys, per run
node --experimental-strip-types e2e/support/github-stub.ts &      # :4319
node --experimental-strip-types e2e/support/namer-stub.ts &       # :4320
node --experimental-strip-types e2e/support/cursor-stub.ts &      # :4321
```

`stack.mjs up` does the same, and `pnpm ci:local` starts the stack with it,
which is why the sessions create path runs there instead of skipping: it needs
a connected installation, and a deployment with no App has none.

The GitHub stub has one endpoint GitHub does not:
`PUT /__stub/installations/{id}` claims an installation id. Each test claims its
own, because connecting an installation is exclusive to a workspace and a second
claim is `GITHUB_003` — the product's rule, not something a test works around.
`support/sessions.ts` wraps that, along with pairing a host through the real
mint-and-redeem flow.

An environment that already ships a Chromium — a container image, a sandbox —
can say where it is instead of downloading the build this Playwright pins; one
at `/opt/pw-browsers/chromium` is used without being named
(`scripts/lib/chromium.mjs`, which the extension's suite and `pnpm screens` share):

```bash
PLAYWRIGHT_CHROMIUM_PATH=/path/to/chromium pnpm e2e:web
```

## The fleet: real runners, several machines

`tests/fleet/` is a third project, and the only one where a host is a real
runner rather than a keypair and a row. Each host is a Debian container
(`fleet/Dockerfile`) with its own Unix account, home, tmux server and host key,
running the runner binary built from this checkout. It pairs through `runner
register` with a token minted by the API, holds the link, clones from a
`git daemon` container seeded with the repositories the GitHub stub lists, and
runs sessions in tmux. The only fake on a host is `claude`, a shim that prints
its argv and hands the pane to a shell.

What it covers: three machines on one account, each session running on the
machine it names (the shell prints its own hostname through the relay); one
machine losing its network going offline alone and coming back to the same
screen; a runner killed with SIGKILL, restarted by the supervisor, adopting its
tmux sessions; another account neither seeing a machine nor starting anything
on it.

```bash
# with the API and the stubs running as below, plus Docker and Go:
pnpm --filter @oppenheimer/e2e e2e:fleet     # builds the image, ~1 minute
KEEP_FLEET=1 pnpm --filter @oppenheimer/e2e e2e:fleet   # leave the hosts up afterwards
docker ps --filter label=dev.oppenheimer.fleet=1
docker exec -it <host> fleet-host cut|restore|kill-runner
```

It is opt-in (`E2E_FLEET=1`, which `e2e:fleet` sets), so `e2e` and `e2e:api`
never select it. The specs that open the console
(`console.spec.ts`, `delete-session.spec.ts`, `remove-host.spec.ts`,
`project-journey.spec.ts`) need it
running (`stack.mjs up --web`) and skip without it. Two things about the hosts are deliberate:

- **The API is reached on the host's loopback.** The runner speaks plain HTTP
  only to loopback, so each container forwards `127.0.0.1:3001` to the API with
  `socat`, and that forwarder is the host's network cable: `fleet-host cut`
  pulls it, existing connections included.
- **The host's name is the one its token was minted with**, because that is the
  name the API keeps. `uniqueHostName()` makes one per worker and rerun.

The container entrypoint's restart loop is a test recipe standing in for
launchd `KeepAlive` and systemd `Restart=always`, not a third way to run the
runner; install, the service units and the signed swap are proved on a real OS.

`tests/fleet/inbox-stress.spec.ts` is the Inbox under load (thirty
sessions in every scenario it reads, ten bots, two readers; about seven
minutes) and runs only with `INBOX_STRESS=1`.

```bash
INBOX_STRESS=1 FLEET_HOSTS=local pnpm --filter @oppenheimer/e2e e2e:fleet tests/fleet/inbox-stress.spec.ts
```

### Hosts on this machine

Where Docker cannot build the fleet's image — a cloud sandbox whose egress
stops at a loopback proxy is the usual case — `FLEET_HOSTS=local` runs the
same hosts on the machine running the suite (`support/fleet-local.ts`): the
same runner build, the same `claude` shim, and `fleet/git-server.sh` bound to
loopback. As root each host is a Unix account of its own (`runner register`
refuses root), marked so teardown removes only accounts it created; as
anyone else each host gets its own HOME and tmux directory. A local host
cannot lose its network alone, so the tests that cut a link skip.
`KEEP_FLEET` is ignored here: what it would leave running is Unix accounts
and a writable git server on the machine itself.

```bash
FLEET_HOSTS=local pnpm --filter @oppenheimer/e2e e2e:fleet
```

### Hosts on simulated networks

`e2e/netsim` puts the browser and each local host on a network of its own:
somewhere in the world, behind fibre, cable, ADSL, 4G, Starlink or a hotel's
Wi-Fi, with the relay in a data centre in Falkenstein. Every packet between
them is delayed, throttled and dropped the way the two last miles and the
distance would (`netsim/README.md`). `tests/netsim/typing.spec.ts` is the bench
built on it: how long a keystroke takes to echo, on the relay and on the
direct path, for every place and connection, written to
`test-results/netsim-typing.md`. Linux and root, with the stack up `--web`:

```bash
PLAYWRIGHT_CHROMIUM_PATH=… pnpm --filter @oppenheimer/e2e e2e:netsim
# narrower: NETSIM_BROWSERS=same-city,tokyo NETSIM_HOSTS=adsl,4g NETSIM_KEYS=10
```

## Running it

```bash
# 1. the stack: Postgres + Redis, both stubs, the migrated API, and the console
#    for the `web` project. `.env` is read, never written; with none, the API
#    runs on .env.example's values (EMAIL_PROVIDER=console is what the suite reads).
node scripts/stack/stack.mjs up --web      # `down` stops what it started

# 2. the tests; the API's log, .stack/api.log, is their mailbox
pnpm test:e2e                              # everything (from the repo root)
pnpm --filter @oppenheimer/e2e e2e:api           # API only, no browser needed
pnpm --filter @oppenheimer/e2e e2e:web           # browser only
pnpm --filter @oppenheimer/e2e e2e:terminal      # the session terminal alone: no stack needed
pnpm --filter @oppenheimer/e2e e2e:ratelimit     # see "The rate-limit test" below
```

`stack.mjs` is the steps it replaces, in order: `pnpm docker:up`, `pnpm
build`, `migration:run`, `node apps/api/dist/main.js > "$API_LOG"`, the two
stubs with `stub-env.ts`'s configuration handed to the API as environment,
and `pnpm --filter @oppenheimer/web dev`. It uses a Postgres and Redis that are
already listening rather than starting its own.

Overridable via environment: `API_URL` (default `http://localhost:3001`),
`WEB_URL` (`http://localhost:3000`), `API_LOG` (`.stack/api.log`, where
`stack.mjs` writes it).

Database settings are **not** a separate knob. `support/db.ts` imports
`@oppenheimer/env/load` and reads the same `DB_HOST` / `DB_PORT` / `DB_USERNAME` /
`DB_PASSWORD` / `DB_DATABASE` from the root `.env` that the API and the
migrations use, so the suite cannot end up asserting against a different
database from the one under test — which would turn every DB-backed assertion
into a meaningless pass. To point at another database, change those variables
(a real environment variable always wins over the file), exactly as you would
for the API.

## No mail server needed

Two flows depend on a link that normally arrives by email. The suite reads them
from where the API already puts them, so there is nothing to install:

- **Password reset** — the token lives in Better Auth's `verification` table,
  as `reset-password:<token>` in the `identifier` column. `support/db.ts` reads
  it.
- **Email verification** — the token is a signed JWT that is never stored, so
  `support/mail.ts` reads it out of the API log instead. With
  `EMAIL_PROVIDER=console` the API's `ConsoleEmailService` logs every message it
  would have sent, which makes the log the mailbox. That is why step 2 above
  redirects the API's output to a file, and why `API_LOG` must point at it.

## Accounts and workspaces

Registering creates an account and nothing else: an account belongs to no
workspace until it creates one from `/onboarding` or accepts an invitation. The
`web` specs therefore start from `provisionedUser()` in `support/web.ts`, which
signs up **and** creates a workspace through the API, so a spec spends its time
on the screen it is about rather than on the two screens before it. Only the
specs about registration and onboarding go through those screens themselves.

Every browser spec mints its own account, so the `web` project runs fully in
parallel and nothing has to be put back afterwards.

## Two conventions worth knowing

**Every test here asserts behaviour the app actually has.** Earlier revisions
carried `test.fail()` annotations naming open security issues (#68, #111, #112);
those are fixed and the annotations are gone. If you add one for a new bug, name
the issue in it — the test then reports green while the bug is present and turns
**red when it is fixed**, which is the signal to delete the annotation.

**Requests carry an `Origin` header.** Better Auth refuses a cookie-bearing
state change that arrives without one (`MISSING_OR_NULL_ORIGIN`) — its CSRF
defence. Browsers always send one; a bare API client does not, so `newContext()`
in `support/auth.ts` sends the web app's origin, which the API trusts. A new
helper that builds its own request context needs the same header.

`newContext()` also sends an `X-Forwarded-For` of its own, and the stack trusts one
proxy (`TRUST_PROXY=1`, from `support/stub-env.ts`). So the API's limits per address,
five host registrations a minute among them, count each context on its own, and no
test that pairs through it waits for another's. Against an API that trusts no proxy
the header is ignored, and those tests wait for the limit instead.

## The rate-limit test

`the API throttles a flood of requests @ratelimit` deliberately trips the global
per-IP limiter (100/minute), which would then refuse every other test sharing
that IP. It is excluded from the default run by `grepInvert` and has its own
script:

```bash
pnpm --filter @oppenheimer/e2e e2e:ratelimit
```

Token minting is separately throttled to 10/minute, so `mintToken` waits out a
429 rather than failing — the limiter has its own test and should not be
re-tested by accident everywhere else.

## Layout

```
e2e/
├── support/
│   ├── auth.ts     # request contexts, sign-up/in/out, reset helpers, problem-doc assertions
│   ├── db.ts       # reset tokens, roles, orgs, sessions, password hashes
│   ├── fleet.ts    # real runners as hosts: pairing, attach, containers
│   ├── fleet-local.ts # the same hosts on this machine (FLEET_HOSTS=local)
│   ├── mail.ts     # reads the console-provider "mailbox" out of the API log
│   ├── netsim.ts   # the browser and hosts on simulated networks (e2e/netsim)
│   └── sessions.ts # installations, pairing tokens, sessions through the API
├── fleet/          # the host image, its entrypoint, the git server, the claude shim
├── netsim/         # the network simulator (Go): namespaces, TUN devices, a router
└── tests/
    ├── api/        # sign-up, sign-in, password reset, verification, protected
    │               # routes, authorization, API tokens, session security, OAuth
    ├── fleet/      # real runners: machines, link loss, adoption, one link per
    │               # host, flow control, the console on a live session
    ├── netsim/     # the typing bench: relay vs direct over simulated links
    ├── screens/    # the console photographed for a pull request (SCREENS=…)
    └── web/        # the same journeys through apps/web in Chromium
```
