# Bun spike

What `../../bun.md` measured with.

- `api-boot.mjs`: boots the built API under `node` or `bun` and times it.
  Its first argument is the running stack API's environment, copied from
  `/proc/<pid>/environ`.
- `package-json-migration.diff`: what `bun install` wrote into the root
  `package.json` when it converted `pnpm-lock.yaml` to `bun.lock`. It copies
  `pnpm.overrides`, `pnpm.patchedDependencies` and `pnpm.packageExtensions`
  to the top level and adds `workspaces` from `pnpm-workspace.yaml`.

The install and test runs were made in two throwaway `git worktree`s of one
commit: one installed by pnpm, one by Bun.
