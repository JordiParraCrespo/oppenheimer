# Oppenheimer desktop

Read the [repository instructions](../../AGENTS.md) and the
[edge-case rules](../../.agents/rules/edge-cases.md) before changing the bridge.

The web console owns the UI. The Electron main process owns the runner socket.
Keep the preload aligned with the console's `LocalTerminals` interface and keep
terminal attachments scoped to the document that opened them.

Only `src/sign-in.cjs` may take a sign-in from outside the window, and only with
the `state` it sent. Keep the code's secret in the main process until a code
comes back, then leave it in the window's cookie: never in an address, where a
link could carry someone else's.

A release is the runner's: the same manifest format, key and server. What an
installed app accepts is `src/releases.cjs`, and what is published is
`scripts/desktop/`; change the two together, because apps already installed read
what the next release publishes.

Run the [routing and Electron tests](README.md#test) when changing navigation,
IPC or terminal lifecycle behavior.
