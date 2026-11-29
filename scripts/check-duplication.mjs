#!/usr/bin/env node
/**
 * The duplication budget: how much of the code is a copy of other code, held
 * under a ceiling (`duplication-budget.json`), the way `bundle-budget.json`
 * holds the console's bundle.
 *
 * A copy is a run of at least `window` meaningful lines that appears more than
 * once, in one file or across files. A line is meaningful once it is trimmed
 * and its whitespace collapsed, and it is not blank, a comment, an import or
 * export list (every name of a multi-line `import { … }`, `export { … }` or Go
 * `import ( … )` included) or a lone closing bracket: those repeat everywhere
 * and copy nothing. The share is
 * the meaningful lines inside a copy over every meaningful line, counted apart
 * for production code and for tests, since a test's arrange block repeats by
 * design more than a feature does.
 *
 * Read: the TypeScript, JavaScript and Go that git tracks under `apps/` and
 * `packages/`, less what a tool writes (`GENERATED`).
 *
 *   node scripts/check-duplication.mjs           check against the budget
 *   node scripts/check-duplication.mjs --list    the largest copies outside tests
 *   node scripts/check-duplication.mjs --list --tests   the same, in tests
 *   node scripts/check-duplication.mjs --rebaseline     set the ceilings to the shares now
 *
 * `--rebaseline` is for a tree that lost code, not one that gained copies:
 * `scripts/starter/prune.mjs` runs it after removing an app, since a share is
 * over all lines and an app with few copies leaves a higher one behind.
 *
 * A share over its ceiling fails, naming the largest copies. Raising a ceiling
 * is the user's call, in its own commit, with the share it replaces; a share
 * well under it is reported so the ceiling can come down.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const BUDGET = join(ROOT, 'scripts/duplication-budget.json');

const SOURCE = /\.(ts|tsx|js|mjs|cjs|go)$/;

/** What a tool writes: copied by its generator, never by a person. */
const GENERATED =
  /(\.gen\.(ts|go)$|\.d\.ts$|\/generated\/|api-client\/src\/|\/migrations\/|routeTree|\/dist\/)/;

const TEST = /(\.(spec|test|e2e)\.[cm]?[jt]sx?$|_test\.go$|\/__tests__\/|\/test\/|\/testdata\/)/;

const TRIVIAL = /^(\/\/|\/\*|\*|#|import\b|\} from |[})\];,]+$)/;

/** The first line of a list of names that runs on to later lines: `import {`, `export type {`, Go's `import (`. */
const LIST_OPENS = /^(?:(?:import|export)(?: type)?(?: [\w$]+,)? \{|import \()$/;

/** The line that closes it: `} from '…';`, `};`, `}` or `)`. */
const LIST_CLOSES = /^[})]/;

/** One line as it is compared: trimmed, whitespace collapsed. */
const normalise = (line) => line.trim().replace(/\s+/g, ' ');

export const isTest = (path) => TEST.test(path);

/**
 * The copies in `files` (`{ path, text }`): for each file, how many meaningful
 * lines it has and which of them sit inside a copy, and each copy as a pair of
 * line ranges (1-based, inclusive), the largest first.
 */
export function findCopies(files, window) {
  const lines = new Map();
  const index = new Map();
  for (const { path, text } of files) {
    const meaningful = [];
    let inList = false;
    text.split('\n').forEach((raw, i) => {
      const line = normalise(raw);
      if (inList) {
        if (LIST_CLOSES.test(line)) inList = false;
        return;
      }
      if (LIST_OPENS.test(line)) {
        inList = true;
        return;
      }
      if (line !== '' && !TRIVIAL.test(line)) meaningful.push({ at: i + 1, line });
    });
    lines.set(path, meaningful);
    for (let i = 0; i + window <= meaningful.length; i += 1) {
      const key = createHash('sha1')
        .update(
          meaningful
            .slice(i, i + window)
            .map((entry) => entry.line)
            .join('\n'),
        )
        .digest('hex');
      const seen = index.get(key);
      if (seen) seen.push({ path, i });
      else index.set(key, [{ path, i }]);
    }
  }

  const copied = new Map();
  const pairs = new Map();
  for (const places of index.values()) {
    if (places.length < 2) continue;
    for (const { path, i } of places) {
      const marks = copied.get(path) ?? new Set();
      for (let k = 0; k < window; k += 1) marks.add(i + k);
      copied.set(path, marks);
    }
    const [first, ...rest] = places;
    for (const other of rest) {
      const key = `${first.path}\0${other.path}`;
      const list = pairs.get(key) ?? [];
      list.push([first.i, other.i]);
      pairs.set(key, list);
    }
  }

  const copies = [];
  for (const [key, list] of pairs) {
    const [a, b] = key.split('\0');
    list.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let run = null;
    const close = () => {
      if (!run) return;
      const at = (path, i) => lines.get(path)[i].at;
      copies.push({
        lines: run.endA - run.startA + window,
        a: { path: a, from: at(a, run.startA), to: at(a, run.endA + window - 1) },
        b: { path: b, from: at(b, run.startB), to: at(b, run.endB + window - 1) },
      });
    };
    for (const [ia, ib] of list) {
      if (run && ia === run.endA + 1 && ib === run.endB + 1) {
        run.endA = ia;
        run.endB = ib;
        continue;
      }
      close();
      run = { startA: ia, endA: ia, startB: ib, endB: ib };
    }
    close();
  }
  copies.sort((x, y) => y.lines - x.lines);

  const perFile = new Map();
  for (const [path, meaningful] of lines) {
    perFile.set(path, { lines: meaningful.length, copied: copied.get(path)?.size ?? 0 });
  }
  return { perFile, copies };
}

/** The share of copied lines, production and tests apart, as percentages to two places. */
export function shares(perFile) {
  const totals = { production: { lines: 0, copied: 0 }, tests: { lines: 0, copied: 0 } };
  for (const [path, { lines, copied }] of perFile) {
    const side = isTest(path) ? totals.tests : totals.production;
    side.lines += lines;
    side.copied += copied;
  }
  const percent = ({ lines, copied }) =>
    lines === 0 ? 0 : Math.round((copied / lines) * 10_000) / 100;
  return {
    production: { ...totals.production, percent: percent(totals.production) },
    tests: { ...totals.tests, percent: percent(totals.tests) },
  };
}

/** The failures (a share over its ceiling) and the notes (a ceiling that can come down). */
export function check(measured, budget, slack = 0.25) {
  const failures = [];
  const notes = [];
  for (const side of ['production', 'tests']) {
    const { percent, copied, lines } = measured[side];
    const ceiling = budget[side].maxPercent;
    if (percent > ceiling) {
      failures.push(
        `${side}: ${percent}% of lines are copies (${copied} of ${lines}), over the budget of ${ceiling}%`,
      );
    } else if (ceiling - percent >= slack) {
      notes.push(
        `${side}: ${percent}% against a budget of ${ceiling}%; lower maxPercent to ${percent}`,
      );
    }
  }
  return { failures, notes };
}

function trackedSources() {
  return (
    execFileSync('git', ['ls-files', 'apps', 'packages'], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 1e8,
    })
      .split('\n')
      .filter((path) => SOURCE.test(path) && !GENERATED.test(path))
      // A tracked file deleted from the working tree (a prune, a change not yet
      // staged) has nothing left to copy.
      .filter((path) => existsSync(join(ROOT, path)))
  );
}

const describe = (copy) =>
  `  ${copy.lines} lines  ${copy.a.path}:${copy.a.from}-${copy.a.to}  ≡  ${copy.b.path}:${copy.b.from}-${copy.b.to}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const budget = JSON.parse(readFileSync(BUDGET, 'utf8'));
  const files = trackedSources().map((path) => ({
    path,
    text: readFileSync(join(ROOT, path), 'utf8'),
  }));
  const { perFile, copies } = findCopies(files, budget.window);
  const measured = shares(perFile);
  const tests = process.argv.includes('--tests');
  const largest = copies.filter((copy) => (isTest(copy.a.path) || isTest(copy.b.path)) === tests);

  if (process.argv.includes('--rebaseline')) {
    const ceiling = ({ lines, copied }) =>
      lines === 0 ? 0 : Math.ceil((copied / lines) * 10_000) / 100;
    const next = {
      ...budget,
      production: { maxPercent: ceiling(measured.production) },
      tests: { maxPercent: ceiling(measured.tests) },
    };
    writeFileSync(BUDGET, `${JSON.stringify(next, null, 2)}\n`);
    console.log(
      `duplication budget: production ${next.production.maxPercent}%, tests ${next.tests.maxPercent}%`,
    );
    process.exit(0);
  }

  if (process.argv.includes('--list')) {
    for (const copy of largest.slice(0, 50)) console.log(describe(copy));
    process.exit(0);
  }

  const { failures, notes } = check(measured, budget);
  for (const side of ['production', 'tests']) {
    const { percent, copied, lines } = measured[side];
    console.log(
      `duplication ${side}: ${percent}% (${copied} of ${lines} lines), budget ${budget[side].maxPercent}%`,
    );
  }
  for (const note of notes) console.log(note);
  if (failures.length > 0) {
    console.error(`\n${failures.join('\n')}\n\nThe largest copies outside tests:`);
    for (const copy of copies.filter((c) => !isTest(c.a.path) && !isTest(c.b.path)).slice(0, 15)) {
      console.error(describe(copy));
    }
    console.error(
      '\nFold the copy you added into the code it repeats. Raising a ceiling in',
      'scripts/duplication-budget.json is the user’s call, in its own commit.',
    );
    process.exit(1);
  }
}
