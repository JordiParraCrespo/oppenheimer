# Oppenheimer desktop

The Electron app opens the Oppenheimer web console in its own window on macOS or Linux.
For a session on this computer, the console can talk to the runner over its Unix socket.
Remote sessions and unavailable local connections use the console's normal network path.

## Run from the repository root

Install the workspace with `pnpm install --frozen-lockfile`. For local development,
follow the [quick start](../../README.md#quick-start) to start the API, web console
and runner. Once the console is listening, open a second terminal and run

```sh
pnpm --filter @oppenheimer/desktop start
```

Electron downloads its platform binary on the first launch. The window opens
`http://localhost:3000` by default. To use an existing deployment, set
`OPPENHEIMER_CONSOLE_URL` in the launch environment to a trusted HTTPS console.
That origin can access the local terminal bridge. Other web origins open in the
system browser.

The app looks for `run/runner.sock` under `RUNNER_HOME` (default `~/.oppenheimer`).
Set `OPPENHEIMER_NO_BRIDGE=1` to use the console without local terminal access.
The app does not install or start the runner.

## Test

```sh
pnpm --filter @oppenheimer/desktop test
pnpm --filter @oppenheimer/desktop test:electron
```

The first command tests link routing. The second launches the workspace app with
a temporary profile, a loopback page and a simulated runner socket. It needs a
display. On headless Linux prefix the second command with `xvfb-run -a`.
The [research scripts](../../product/research/spikes/desktop-spike/) exercise
the app against a live console.
