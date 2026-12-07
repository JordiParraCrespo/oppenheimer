# oxlint and oxfmt in place of Biome

A measurement note, written on 2026-12-06. The question came from a post
comparing oxlint with ESLint (3.4 s to 0.5 s) and oxfmt with Prettier
(10.6 s to 1.9 s). We do not run ESLint or Prettier. Biome lints and formats
here, and oxlint already runs for `pnpm lint:design`. So the question is
whether oxlint and oxfmt are worth taking over from Biome.

It decides nothing. The spike's configs and the plugin port are in
`research/spikes/oxc/`.

Every number comes from one Linux sandbox with 4 cores, on 7,541 files,
using Biome 2.5.5, oxlint 1.96.0 and oxfmt 0.81.0. Each timing is the median
of five interleaved runs over the whole tree. The local stack was starting
beside it, so the absolute numbers are noisy. The ratios held run to run.

## 1. Speed (measured)

| Job | Biome | oxc | Ratio |
|---|---|---|---|
| Lint, as configured (Biome with its 3 Grit plugins; oxlint with react and import) | `biome lint`: 5.7 s | `oxlint`: 1.2 s | 4.6× |
| Lint without plugins (Biome without Grit; oxlint without the import plugin) | 4.8 s | 0.5 s | 10× |
| Lint with one JS plugin (the `query-skip-token` port) | n/a | 1.3 s | n/a |
| Format check | `biome format`: 2.3 s | `oxfmt --check`: 0.37 s | 6× |
| What CI runs (lint and format together) | `biome check .`: 6.7 s | both: about 1.6 s | 4× |

The post's ratios hold against Biome too: Biome is a Rust tool and still
4 to 6 times slower. What a switch saves is about 5 s per `pnpm ci:local`.
The lint job runs beside the build and the tests, so this saving is
probably not on the run's critical path (inferred: no full `ci:local` was
timed). In the editor, both tools check one file in milliseconds.

## 2. What a switch costs (measured unless marked)

- **One reformat of 552 files.** oxfmt follows Prettier 3, and Biome does
  not. Of those files, 482 are in `apps/api`, almost all for one shape:
  `class X implements ICommandHandler<A, B>` breaks inside the generic
  instead of before `implements`. The rest are JSON, YAML, HTML and TOML,
  which oxfmt formats and Biome is not set to. One commit, but it
  conflicts with every open branch.
- **Import sorting.** Biome's `organizeImports` runs as part of `check`.
  oxfmt's import sorting is experimental and orders imports differently, so
  turning it on would mean a second reformat (inferred; not run).
- **The three Grit plugins.** They become oxlint JS plugins.
  `query-skip-token` took 25 lines and flags exactly the two fixture cases
  Biome flags (lines 18 and 27 of
  `biome-plugins/fixtures/query-skip-token.ts`). The fixture check
  (`pnpm check:biome-plugins`) would need rewriting, because it relies on
  `biome-ignore` comments it can find unused.
- **202 `biome-ignore` comments in 133 files**, each rewritten as an
  `oxlint-disable-next-line` under the matching rule name, plus 216 files
  that name Biome (rules, skills, hooks, docs, the CI plan).
- **Rule triage.** With the Biome config translated, oxlint raises about
  150 findings Biome does not. The samples read were mostly configuration or
  false positives:
  - `no-unstable-nested-components` (49) fires on render props such as
    `bot={(id) => <BotOpenTab … />}`; `allowAsProps` would fix it.
  - `no-restricted-imports` fires on `import type * as React`.
  - `rules-of-hooks` fires on test helpers named `use…`.

  A few are worth a look in their own right: `set-state-in-effect` (11),
  `refs` (4) and `react-hooks/rules-of-hooks` on a `useEffectEvent`
  callback. These are React Compiler rules that Biome does not have.
- **0.x.** oxfmt is at 0.81, and its config migration still cannot carry
  over Biome's `overrides`.

## 3. Reading

The post's speedup is real, but against Biome it buys about 5 seconds a run,
off the critical path. Paying for it means:

- a 552-file reformat;
- a second import order;
- porting plugins and 202 suppressions;
- triaging about 150 new findings;
- moving the formatter to a 0.x tool.

That is a poor trade today. Two things would change it:

- oxfmt reaches 1.0 with import sorting that is not experimental;
- the React Compiler rules (`set-state-in-effect`, `refs`, the stricter
  `rules-of-hooks`) become something we want enforced.

oxlint already runs for `pnpm lint:design`, so the second needs no new tool.
Turning those rules on in that run, or in a separate oxlint step beside
Biome, is the cheap way to get them, and it would be a `/propose`.
