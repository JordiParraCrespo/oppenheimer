# Oppenheimer desktop

The Electron app opens the Oppenheimer web console in its own window on macOS, Linux and Windows. Windows uses the network relay.
On macOS and Linux, for a session on this computer, the console can talk to the runner over its Unix socket.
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
Use email and password to sign into Electron. Google and GitHub sign-in are
available in the web console only. Browser sign-in does not sign in the app.

The app looks for `run/runner.sock` under `RUNNER_HOME` (default `~/.oppenheimer`).
Set `OPPENHEIMER_NO_BRIDGE=1` to use the console without local terminal access.
The app does not install or start the runner.

## Test

```sh
pnpm --filter @oppenheimer/desktop test
pnpm --filter @oppenheimer/desktop test:electron
```

The first command tests link routing, release settings and update prompts. The second launches the workspace app with
a temporary profile, a loopback page and a simulated runner socket. It needs a
display. On headless Linux prefix the second command with `xvfb-run -a`.
The [research scripts](../../product/research/spikes/desktop-spike/) exercise
the app against a live console.

## Build and update

Run `pnpm --filter @oppenheimer/desktop pack:local` for an unpacked smoke build in
`apps/desktop/dist`. It uses the development console settings and never checks for updates.
File → New Console Window opens another view with the same sign-in. If the console
is offline at launch, start the stack and select Retry.

For a release, set `OPPENHEIMER_CONSOLE_URL` to the trusted HTTPS console and
`OPPENHEIMER_UPDATE_URL` to a dedicated HTTPS directory for this platform and CPU
architecture. Both are built into the release. Never put secrets in either URL.
Build on the target OS with the signing identity available to electron-builder.

- On macOS, configure a Developer ID Application certificate and an Apple
  notarization keychain profile (`APPLE_KEYCHAIN_PROFILE`). Run
  `pnpm --filter @oppenheimer/desktop dist:mac` for the DMG and update ZIP.
- On Windows, configure the publisher's signing certificate through the build
  environment (`WIN_CSC_LINK` and `WIN_CSC_KEY_PASSWORD`). Run
  `pnpm --filter @oppenheimer/desktop dist:win` for the NSIS installer.

These commands require signing and do not publish. Test the installer on the
target platform. For each new version, put the signed artifacts and blockmaps
in the configured directory before replacing its latest-mac.yml or latest.yml.
Keep the signing identity stable. Installed releases check at startup and every
six hours, download in the background and ask before restarting.
