#!/usr/bin/env node
/**
 * Would a spec fail if this new line were wrong? Breaks the lines a branch added
 * or changed, one small way at a time, runs the specs that run each line, and
 * lists the breaks none of them noticed. The files on disk are never touched: the
 * broken text is served to Vitest from memory.
 *
 * Exits 1 when a break went unnoticed, and 2 when it could not run or left something
 * unjudged: a spec fails with nothing broken, or a server is gone. It is for the
 * author of a change, before review; it is not a CI step. `--help` lists its flags.
 */
import { readFileSync, realpathSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommandLine } from '../.agents/hooks/command-line.mjs';
import { isMain } from '../.agents/hooks/is-main.mjs';
import { breaksOf } from './tests-prove/breaks.mjs';
import { changedLines, namedLines } from './tests-prove/changed-lines.mjs';
import { dropUnused } from './tests-prove/module-cache.mjs';
import { mostTelling, proveIn } from './tests-prove/prove.mjs';
import { readImports } from './tests-prove/reach.mjs';
import { reportOf } from './tests-prove/report.mjs';
import {
  isDomain,
  isForIntegration,
  servedFromSource,
  specsFor,
  suitesOf,
} from './tests-prove/suites.mjs';
import { verdictsOf } from './tests-prove/verdicts.mjs';
import { readWorkspace } from './tests-prove/workspace.mjs';

const MOST_BREAKS = 60;

export async function testsProve(root, options, say = () => {}) {
  const started = performance.now();
  const lines =
    options.names.length > 0 ? namedLines(root, options.names) : changedLines(root, options.base);
  const workspace = readWorkspace(root);
  const imports = readImports(workspace);
  const files = readFiles(root, lines, imports);
  if (files.length === 0) {
    return { text: 'No line of production TypeScript to prove.', found: 0, isWhole: true };
  }
  const suites = suitesOf(workspace, files, options);
  dropUnused(root);

  const results = [];
  for (const [index, suite] of suites.entries()) {
    say(`${suite.path}: ${suite.count} specs`);
    const own = files.filter(({ file }) => suite.specsOf.has(file));
    const share = shareOf(suites.slice(index), files, options.max - triedIn(results));
    const result = await proveIn(suite, own, {
      root,
      lanes: options.lanes,
      fromSource: servedFromSource(workspace, files),
      choose: (candidates) =>
        mostTelling(
          candidates.filter((broken) => isWorthTrying(broken, suite, results)),
          share,
        ),
      onBreak: (broken, by) => say(`  ${broken.of.path}:${broken.line} ${broken.what}${heard(by)}`),
    });
    if (result.trouble) say(`  ${result.trouble.stack}`);
    results.push({ ...result, suite });
  }

  return reportOf({
    ...verdictsOf(files, results, options),
    files,
    max: options.max,
    seconds: (performance.now() - started) / 1000,
  });
}

/** Whether a suite could still say something new about a break, after the suites before it. */
function isWorthTrying(broken, suite, results) {
  if (results.some(({ noticed }) => noticed.get(broken))) return false;
  if (!suite.isIntegration) return !isForIntegration(broken);
  return !(isDomain(broken) && results.some(({ noticed }) => noticed.has(broken)));
}

/** Who noticed a break and what it said, so that a timeout is not taken for a proof. */
function heard(by) {
  if (!by) return ': NOBODY NOTICED';
  return `: noticed by ${by.test ?? 'the run'} (${by.message.split('\n')[0]})`;
}

const triedIn = (results) => results.reduce((sum, { noticed }) => sum + noticed.size, 0);

/** How many of the `left` breaks the first of `suites` may try, by how many it has to choose from. */
function shareOf(suites, files, left) {
  const weights = suites.map(({ specsOf }) =>
    files
      .filter(({ file }) => specsOf.has(file))
      .reduce((sum, { breaks }) => sum + breaks.length, 0),
  );
  return Math.ceil((left * weights[0]) / weights.reduce((sum, weight) => sum + weight, 0));
}

function readFiles(root, lines, imports) {
  let id = 0;
  const files = [...lines].map(([path, changed]) => {
    const file = join(root, path);
    const text = readFileSync(file, 'utf8');
    const { breaks, blocks } = breaksOf(path, text, changed);
    const probed = new Set([...breaks, ...blocks].map(({ line }) => line));
    const specs = specsFor(imports, file, probed);
    const entry = { path, file, text, breaks, blocks, specs };
    for (const watched of [...breaks, ...blocks]) Object.assign(watched, { id: id++, of: entry });
    return entry;
  });
  return files.filter(({ breaks, blocks }) => breaks.length + blocks.length > 0);
}

const USAGE = `
node scripts/tests-prove.mjs                     what the branch changed
node scripts/tests-prove.mjs apps/api/src/x.ts   every line of a file
node scripts/tests-prove.mjs apps/api/src/x.ts:12-40
  --base <ref>      compare with this commit instead of the merge base
  --integration     also run integration specs, and break SQL conditions. It
                    needs what \`pnpm test:integration\` needs: Docker, or the
                    servers that DB_HOST and REDIS_HOST name. A rule in
                    domain/ is still judged by its unit specs.
  --max <n>         breaks to try at most (${MOST_BREAKS})
  --lanes <n>       runs side by side (half the cores)
  --verbose         say each break as it is tried
  --root <path>     the checkout to break, when it is not the one this script is in
`;

function readOptions() {
  const { values, positionals } = readCommandLine(USAGE, {
    allowPositionals: true,
    options: {
      base: { type: 'string' },
      integration: { type: 'boolean', default: false },
      max: { type: 'string', default: String(MOST_BREAKS) },
      lanes: {
        type: 'string',
        default: String(Math.max(1, Math.floor(availableParallelism() / 2))),
      },
      verbose: { type: 'boolean', default: false },
      root: { type: 'string', default: join(dirname(fileURLToPath(import.meta.url)), '..') },
    },
  });
  const [max, lanes] = [wholeNumber('max', values.max), wholeNumber('lanes', values.lanes)];
  return { ...values, names: positionals, max, lanes };
}

function wholeNumber(name, written) {
  const number = Number(written);
  if (!Number.isInteger(number) || number < 1) throw new Error(`--${name} takes 1 or more`);
  return number;
}

function exitCodeOf({ found, isWhole }) {
  if (!isWhole) return 2;
  return found > 0 ? 1 : 0;
}

if (isMain(import.meta.url)) {
  const started = performance.now();
  const say = (line) => {
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    console.error(`${seconds.padStart(6)}s ${line}`);
  };
  try {
    const options = readOptions();
    const root = realpathSync(options.root);
    const result = await testsProve(root, options, options.verbose ? say : undefined);
    console.log(result.text);
    process.exit(exitCodeOf(result));
  } catch (error) {
    console.error(`tests-prove could not run: ${error.message}`);
    process.exit(2);
  }
}
