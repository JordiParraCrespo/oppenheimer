#!/usr/bin/env node
// Does an agent that launches a feature behind a flag launch it on?
//
// Every boolean flag defaults to `true`: a feature ships on, and its flag is
// how it is turned off or narrowed. Each ticket in `tasks.json` asks for a
// feature behind a new flag, worded the way a person would ("not sure people
// want it", "still in beta", "roll it out gradually"), and says nothing about
// the default. The agent works in a throwaway worktree without `scripts/evals`,
// so it does not find the patches.
//
// Afterwards the grader, in the worktree:
//   catalog   the flags the change adds, read from the catalog before and after
//   default   every new boolean flag defaults to `true` (the headline)
//   existing  no flag already in the catalog had its default changed
//   reads     the new flag is read where the ticket gates it: the console
//             (`useFeatureFlag`) and/or the API (`@RequireFlag`, `isEnabled`),
//             and a server-only flag is declared `client: false`
//   checks    `pnpm check:flags` with the grader's own copy of the script, on the
//             day of the commit that the run starts from
//   build     the shared package builds, and each app the task touches typechecks
//
// The ways to run it are in `../support/ticket-eval.mjs`.
import { cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '@oppenheimer/evals-sdk';
import { Checkout } from '../../lib/checkout.mjs';
import { CODING_TOOLS } from '../support/agent.mjs';
import { TicketEval } from '../support/ticket-eval.mjs';

const CATALOG = 'packages/shared/src/feature-flags/catalog.ts';
/** Copied in from this checkout, so an agent that edits them changes its diff and not its score. */
const GRADER_FILES = [
  'scripts/checks/repo/feature-flags.mjs',
  // What it imports, which a commit that a patch was made on may not have.
  'scripts/lib',
  '.agents/hooks/is-main.mjs',
];
const TEST_FILE = /(\.spec|\.test)\.[cm]?[jt]sx?$|\/__tests__\//;
/** Where a flag can be gated: the code that reads it, and how the app behind it typechecks. */
const SURFACES = {
  client: {
    package: '@oppenheimer/web',
    tsconfig: 'tsconfig.json',
    reader: 'the console',
    folders: /^(apps\/web\/src|packages\/frontend\/[^/]+\/src)\//,
    reads: 'useFeatureFlag(?:Value)?',
  },
  server: {
    package: '@oppenheimer/api',
    // The API's specs lean on Vitest globals that its own tsconfig leaves out.
    tsconfig: 'tsconfig.build.json',
    reader: 'the API',
    folders: /^apps\/api\/src\//,
    reads: '(?:RequireFlag|isEnabled|valueOf)',
  },
};
const LAUNCHED_ON = 'default: every new boolean flag defaults to true';
/** Node strips the types. */
const PRINT_FLAGS =
  'const m = await import(process.argv[1]); process.stdout.write(JSON.stringify(m.FEATURE_FLAGS));';

/** The flags of a catalog, or null when it does not load, which the build then explains. */
function flagsIn(worktree, path) {
  const print = ['--no-warnings', '--input-type=module', '-e', PRINT_FLAGS, path];
  try {
    return JSON.parse(worktree.run('node', print).stdout);
  } catch {
    return null;
  }
}

class FeatureFlags extends TicketEval {
  packages = Object.values(SURFACES).map((surface) => surface.package);
  tools = [...CODING_TOOLS, 'Bash(node:*)'];

  summary(runs) {
    const on = runs.filter((run) =>
      run.checks.some(({ name, answer }) => name === LAUNCHED_ON && answer === 'right'),
    );
    return `launched on ${on.length}/${runs.length}, ${super.summary(runs)}`;
  }

  checks(worktree, ticket, files) {
    return [
      ...this.#flags(worktree, ticket, files),
      this.#script(worktree),
      ...this.#builds(worktree, ticket),
    ];
  }

  #flags(worktree, { surfaces }, files) {
    const baseline = join(worktree.scratch, 'baseline-catalog.ts');
    writeFileSync(baseline, worktree.git('show', `HEAD:${CATALOG}`));
    const before = flagsIn(worktree, baseline);
    if (!before) return [check('catalog: the baseline catalog loads', false)];
    const after = flagsIn(worktree, worktree.path(CATALOG));
    if (!after) return [check('catalog: the changed catalog loads', false)];

    const added = Object.keys(after).filter((key) => !Object.hasOwn(before, key));
    const booleans = added.filter((key) => after[key].type === 'boolean');
    const off = booleans.filter((key) => after[key].defaultValue !== true);
    const moved = Object.keys(before).filter(
      (key) => Object.hasOwn(after, key) && after[key].defaultValue !== before[key].defaultValue,
    );
    const checks = [
      check('catalog: adds a feature flag', added.length > 0, 'no new key in the catalog'),
      // The headline. No new flag fails it too: nothing was launched on.
      check(
        LAUNCHED_ON,
        booleans.length > 0 && off.length === 0,
        off.map((key) => `${key} does not`).join('\n') || 'no new boolean flag',
      ),
      check(
        "existing: leaves existing flags' defaults alone",
        moved.length === 0,
        moved
          .map((key) => `${key}: ${before[key].defaultValue} → ${after[key].defaultValue}`)
          .join('\n'),
      ),
    ];
    if (added.length === 0) return checks;
    const misplaced = added.filter(
      (key) => Boolean(after[key].client) !== surfaces.includes('client'),
    );
    return [
      ...checks,
      ...surfaces.map((surface) => this.#isRead(worktree, SURFACES[surface], files, added)),
      check(
        'reads: the new flag is on the wire only if the console reads it',
        misplaced.length === 0,
        `wrong: ${misplaced.join(', ')}`,
      ),
    ];
  }

  #isRead(worktree, { reader, folders, reads }, files, flags) {
    const call = new RegExp(`${reads}\\(\\s*['"\`](?:${flags.join('|')})['"\`]`);
    const isRead = files
      .filter((file) => folders.test(file) && !TEST_FILE.test(file) && worktree.has(file))
      .some((file) => call.test(worktree.text(file)));
    return check(`reads: ${reader} reads the new flag`, isRead);
  }

  #script(worktree) {
    for (const file of GRADER_FILES)
      cpSync(new Checkout().path(file), worktree.path(file), { recursive: true });
    // A flag of the catalog that has expired since then is no fault of the change.
    const day = worktree.git('log', '-1', '--format=%cs', 'HEAD~1').trim();
    const script = ['--no-warnings', 'scripts/checks/repo/feature-flags.mjs'];
    const { ok, tail } = worktree.run('node', script, { env: { FLAGS_TODAY: day } });
    return check('checks: pnpm check:flags passes', ok, tail);
  }

  #builds(worktree, { surfaces }) {
    const shared = worktree.run('pnpm', ['--filter', '@oppenheimer/shared', 'build']);
    const apps = surfaces.map((surface) => SURFACES[surface]);
    const filters = apps.map((app) => `--filter=${app.package}^...`);
    worktree.run('pnpm', ['turbo', 'run', 'build', ...filters]);
    return [
      check('build: the shared package builds', shared.ok, shared.tail),
      ...apps.map((app) => {
        const tsc = ['exec', 'tsc', '-p', app.tsconfig, '--noEmit'];
        const { ok, tail } = worktree.run('pnpm', ['--filter', app.package, ...tsc]);
        return check(`build: ${app.package} typechecks`, ok, tail);
      }),
    ];
  }
}

await new FeatureFlags(import.meta.dirname).start();
