# Query-key eval

Does an agent follow the query-key conventions
(`apps/docs/docs/architecture/query-keys.md`) when nobody tells it to? A task
in `tasks.json` is a ticket that names the hook to add and says nothing about
keys. `claude -p` does it in a throwaway worktree with `scripts/evals` removed.
The grader then runs the Biome plugins the task names, the consumer build and
tests, and `hidden/<task>.spec.tsx` against a real `QueryClient`.

```bash
pnpm turbo run build --filter=@oppenheimer/evals-sdk   # once
node scripts/evals/query-keys/run.mjs [--case <ticket>] [--model <id>]   # the agent
node scripts/evals/query-keys/run.mjs --reference   # every check is right
node scripts/evals/query-keys/run.mjs --control     # each patch fails a check, and each check fails under one
node scripts/evals/query-keys/run.mjs --case <ticket> --patch <file>   # grade a saved diff
```

`reference/<task>.patch` is a correct solution. `controls/<task>.<variant>.patch`
is a small known-bad change applied on top of it. Both start from `patchRef` in
`tasks.json`, the commit they were made on. When the console gets what a ticket
asks for, the ticket is spent: write another. The options, the exit codes and
the reports (`reports/`, git-ignored) are those of every eval on
`../support/ticket-eval.mjs`. This is not a CI job: each agent run costs tokens.
