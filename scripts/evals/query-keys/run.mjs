#!/usr/bin/env node
// Does an agent follow the query-key conventions when nobody tells it to?
//
// Each ticket in `tasks.json` asks @oppenheimer/frontend-consumer for a query
// or a mutation hook. It names the public API (the repository's method, the
// hook) the way a real one would, and says nothing about keys. The agent works
// in a throwaway worktree without `scripts/evals`, so it finds neither the
// spec in `hidden/` nor the patches.
//
// Afterwards the grader runs, in the worktree:
//   lint    the Biome plugins the ticket names, over the files the agent changed,
//           with the repo's own biome.json and plugins put back first
//   build   `pnpm --filter @oppenheimer/frontend-consumer build` (tsc)
//   tests   the package's existing tests
//   hidden  hidden/<ticket>.spec.tsx, copied in only now: one `it` per
//           guideline, asked of a real QueryClient
//
// The ways to run it are in `../support/ticket-eval.mjs`.
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { check } from '@oppenheimer/evals-sdk';
import { TicketEval } from '../support/ticket-eval.mjs';

const HERE = import.meta.dirname;
const CONSUMER = 'packages/frontend/consumer';
const CONSUMER_PACKAGE = '@oppenheimer/frontend-consumer';
const TESTS = `${CONSUMER}/src/react/__tests__`;
/** Put back before linting, so an agent that edits them changes its diff and not its score. */
const LINT_RULES = ['biome.json', 'biome-plugins'];
const LONGEST_FAILURE_LINES = 4;

/** Each plugin by its own message: Biome reports what any of them finds as `plugin`, without its name. */
function pluginsByMessage(worktree) {
  const plugins = worktree.entries('biome-plugins').files.filter((file) => file.endsWith('.grit'));
  return Object.fromEntries(
    plugins.map((file) => {
      const said = /message="([^"]+)"/.exec(worktree.text(`biome-plugins/${file}`));
      return [said?.[1], file.slice(0, -'.grit'.length)];
    }),
  );
}

class QueryKeys extends TicketEval {
  packages = [CONSUMER_PACKAGE];

  checks(worktree, ticket, files) {
    const build = worktree.run('pnpm', ['--filter', CONSUMER_PACKAGE, 'build']);
    const tests = worktree.run('pnpm', ['--filter', CONSUMER_PACKAGE, 'test']);
    return [
      ...this.#lint(worktree, files, ticket.plugins ?? []),
      check('build: consumer builds (tsc)', build.ok, build.tail),
      check('tests: existing consumer tests pass', tests.ok, tests.tail),
      ...this.#hidden(worktree, ticket),
    ];
  }

  /** One for each plugin that the ticket names, and one for any other that finds something: a plugin with nothing to look at is no free point. */
  #lint(worktree, files, plugins) {
    const sources = files.filter((file) => /\.tsx?$/.test(file) && worktree.has(file));
    if (sources.length === 0) return [check('lint: the change touches TypeScript files', false)];
    worktree.git('checkout', 'HEAD', '--', ...LINT_RULES);
    const lint = ['exec', 'biome', 'lint', '--reporter=json', '--max-diagnostics=none'];
    const { stdout, tail } = worktree.run('pnpm', [...lint, ...sources]);
    let diagnostics;
    try {
      ({ diagnostics } = JSON.parse(stdout));
    } catch {
      return [check('lint: biome ran', false, tail)];
    }
    const named = pluginsByMessage(worktree);
    const found = Map.groupBy(
      diagnostics.filter(({ category }) => category === 'plugin'),
      ({ message }) => named[message] ?? 'an unknown plugin',
    );
    return [...new Set([...plugins, ...found.keys()])].map((plugin) => {
      const hits = found.get(plugin) ?? [];
      const where = hits.map(({ location, message }) => `${location?.path ?? '?'}: ${message}`);
      return check(`lint: no ${plugin} findings`, hits.length === 0, where.join('\n'));
    });
  }

  /** The spec the agent never saw: one check for each of its tests. */
  #hidden(worktree, { ticket }) {
    const spec = `${ticket}.spec.tsx`;
    cpSync(join(HERE, 'hidden/_harness.tsx'), worktree.path(`${TESTS}/_eval-harness.tsx`));
    const copy = `${TESTS}/zz-eval-${spec}`;
    cpSync(join(HERE, 'hidden', spec), worktree.path(copy));
    // In the worktree, where a reset takes it away: the next run must not read this one's.
    const report = worktree.path('eval-hidden.json');
    const file = relative(CONSUMER, copy);
    const vitest = ['vitest', 'run', file, '--reporter=json', `--outputFile=${report}`];
    worktree.run('pnpm', ['--filter', CONSUMER_PACKAGE, 'exec', ...vitest]);
    if (!existsSync(report)) return [check('hidden: the spec ran', false)];
    const { testResults } = JSON.parse(readFileSync(report, 'utf8'));
    const results = testResults.flatMap(({ assertionResults }) => assertionResults);
    if (results.length === 0) {
      const why = testResults.map(({ message }) => message).join('\n');
      return [check('hidden: the spec loaded', false, why)];
    }
    return results.map(({ title, status, failureMessages = [] }) => {
      const why = failureMessages.join('\n').split('\n').slice(0, LONGEST_FAILURE_LINES);
      return check(`hidden: ${title}`, status === 'passed', why.join('\n'));
    });
  }
}

await new QueryKeys(HERE).start();
