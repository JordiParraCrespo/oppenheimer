// Package agents holds one folder per coding agent, each a package with what
// the runner knows of that agent beyond its catalog entry
// (`packages/shared/src/agents`):
//
//   - `screen.json`, what its terminal shows in each state, read by the
//     engine in `sessions/adapters/manifest`;
//   - its conversation reader, when it has one, under the contract in
//     `sessions/adapters/transcript/chat`, or, for an agent that keeps its
//     conversations as messages made of parts, a store of them for
//     `sessions/adapters/transcript/parts` to follow;
//   - how its CLI is told a folder is trusted, when it asks, under the contract
//     in `sessions/adapters/agenttrust/trust`;
//   - how its settings are given a session's model, when its command line takes
//     none, under the contract in `sessions/adapters/agentmodel/setting`;
//   - `testdata/screens/<state>.txt` or `<state>-<what>.txt`, screens it drew,
//     each beside a `.title` when the pane had one;
//   - `testdata/chat.jsonl`, for an agent with a reader, the chat a saved
//     conversation reads as (`chattest.Saved`).
//
// An agent imports the contracts and never another agent. The tests in
// `internal/arch` keep its name out of everything else, and the test here
// fails an agent with no saved examples. Agents that have not moved yet are
// listed there.
package agents
