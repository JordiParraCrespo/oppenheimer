# @oppenheimer/backend-engine

The bots' own agent loop, under the name it was first imported by. The code
is [`@oppenheimer/agents-sdk`](../../agents-sdk/README.md), which runs in a
browser as well as in Node; this package re-exports the model providers, the
transport and `runTurn` from it and holds nothing else. Each value is the
SDK's own, so `error instanceof ModelError` holds across the two
(`src/__tests__/compatibility.spec.ts`).

New code imports `@oppenheimer/agents-sdk`. Nothing in this repository imports
this package any more.
