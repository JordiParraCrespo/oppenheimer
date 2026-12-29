# Oppenheimer desktop

Read the [repository instructions](../../AGENTS.md) and the
[edge-case rules](../../.agents/rules/edge-cases.md) before changing the bridge.

The web console owns the UI. The Electron main process owns the runner socket.
Keep the preload aligned with the console's `LocalTerminals` interface and keep
terminal attachments scoped to the document that opened them.

Run the [routing and Electron tests](README.md#test) when changing navigation,
IPC or terminal lifecycle behavior.
