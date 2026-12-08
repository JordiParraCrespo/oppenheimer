# oxc spike: oxlint and oxfmt in place of Biome

What `../../oxlint-oxfmt.md` measured with. Nothing here is wired into the
repository; the configs are the Biome config translated by hand
(`oxlintrc.json`) and by `oxfmt --migrate=biome` (`oxfmtrc.json`).

- `oxlintrc.json`: correctness rules, the typescript, unicorn, oxc, react
  and import plugins, unused-variable options matching Biome's (a leading
  `_` is allowed), and the `react` import fence for `useEffect` and memo.
- `oxfmtrc.json`: 2 spaces, width 100, single quotes, semicolons, trailing
  commas, Biome's ignore list.
- `query-skip-token.mjs` with `plugin.oxlintrc.json`:
  `biome-plugins/query-skip-token.grit` ported to an oxlint JS plugin.

Install the tools outside the workspace so the lockfile stays as it is:

```bash
mkdir -p /tmp/oxc && cd /tmp/oxc && npm init -y && npm i oxlint@1.96.0 oxfmt@0.81.0
```

oxlint and oxfmt resolve `ignorePatterns` against the config file's folder.
Copy the two configs to the repository root as `.oxlintrc.json` and
`.oxfmtrc.json` before running them, and delete the copies afterwards:

```bash
/tmp/oxc/node_modules/.bin/oxlint .
```

```bash
/tmp/oxc/node_modules/.bin/oxfmt --check .
```

```bash
/tmp/oxc/node_modules/.bin/oxlint -c product/research/spikes/oxc/plugin.oxlintrc.json biome-plugins/fixtures/query-skip-token.ts
```
