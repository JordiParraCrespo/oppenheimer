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

Email and password sign in inside the window. Google and GitHub open the system
browser, because Google refuses to sign anyone in inside an app's own window.
The browser signs in on the console's `/desktop-sign-in` page, then hands the app
a code that works once, for a minute, and only with the secret that app kept
(`src/sign-in.cjs`; the API's half is
`apps/api/src/auth/infrastructure/desktop-sign-in.util.ts`). The app waits 15
minutes on a port of `127.0.0.1`. Pressing either button again starts over. The
console it opens must be at least as new as the app.

The app looks for `run/runner.sock` under `RUNNER_HOME` (default `~/.oppenheimer`).
Set `OPPENHEIMER_NO_BRIDGE=1` to use the console without local terminal access.
The app does not install or start the runner.

## Test

```sh
pnpm --filter @oppenheimer/desktop test
pnpm --filter @oppenheimer/desktop test:electron
```

The first command tests link routing, the browser sign-in, release settings, the signed manifest and update prompts. The second launches the workspace app with
a temporary profile, a loopback page and a simulated runner socket. It needs a
display. On headless Linux prefix the second command with `xvfb-run -a`.
The [research scripts](../../product/research/spikes/desktop-spike/) exercise
the app against a live console.

## Build and update

Run `pnpm --filter @oppenheimer/desktop pack:local` for an unpacked smoke build in
`apps/desktop/dist`. It uses the development console settings and never checks for updates.
File → New Console Window opens another view with the same sign-in. If the console
is offline at launch, start the stack and select Retry.

## Release

A release goes the runner's way: a tag builds it, the offline key signs it on
your machine, and the dev server serves it. A version with a pre-release part
is a **beta**, any other is **stable**.

1. Push the tag, `desktop-v0.2.0-beta.1` or `desktop-v0.2.0`. The
   `Release desktop` workflow builds a DMG and an update archive for Apple
   silicon and Intel Macs and an AppImage for 64-bit Linux, and attaches them to
   the GitHub release with an unsigned manifest.
2. On the machine with the release key, sign and publish it:

   ```sh
   DEV_SSH_HOST=oppenheimer-dev DEV_HOSTNAME=dev.example.com \
     scripts/desktop/publish-dev.sh 0.2.0-beta.1 ~/secure/runner-release.key
   ```

   It prints the addresses to download the app from.

The workflow uses what the runner's release has already set up
([Runner releases](../../deploy/dev/README.md#runner-releases)): the Developer ID
certificate, the notarization key, `RUNNER_RELEASE_PUBLIC_KEYS` and
`RUNNER_RELEASE_BASE_URL`. The app opens the console at that address; set the
repository variable `DESKTOP_CONSOLE_URL` when it is somewhere else. Keep the
certificate and the key: an installed app takes no update signed by another.

There is no Windows release, for want of a certificate to sign one with. On
Windows, run the app from the repository.

### How an installed app updates

It checks when it starts and every six hours, downloads in the background and
asks before it restarts. It reads the same signed manifest a runner does
(`src/releases.cjs`) and refuses one the release key did not sign, or a download
whose digest is not the one signed. A beta follows both channels and takes the
newer version, so it ends on the stable release it became. To try betas, install
one.

An app never goes back to an older version by itself. To undo a bad release,
publish the previous code under a higher version. The files of earlier versions
stay on their GitHub releases.
