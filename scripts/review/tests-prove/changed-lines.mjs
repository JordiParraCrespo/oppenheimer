import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { branchBase, LARGEST_ANSWER } from '../../../.agents/hooks/branch.mjs';
import { counted } from '../../practices/support/text.mjs';

/** Which lines of production TypeScript the branch added or changed. */

const TYPESCRIPT = /\.tsx?$/;
const NOT_PRODUCTION = [
  /(^|\/)(__tests__|testing|migrations|e2e|playwright|evals|dist|scripts)\//,
  /\.(spec|test|spec-support|gen|stories)\.tsx?$/,
  // A tool's own settings. Inside a `src/` the same names hold what a deployment sets.
  /^(?!.*\/src\/).*\.(config|setup)\.tsx?$/,
  /\.d\.ts$/,
  /^apps\/(docs|landing|web-showcase)\//,
  /^packages\/(tsconfig|translations|frontend\/api-client)\//,
];

export const isProduction = (path) =>
  TYPESCRIPT.test(path) &&
  /^(apps|packages)\//.test(path) &&
  !NOT_PRODUCTION.some((pattern) => pattern.test(path));

/** Whatever a person's own git settings are, it answers in the same words. */
const git = (root, ...args) =>
  execFileSync(
    'git',
    ['-c', 'core.quotePath=false', '-c', 'diff.suppressBlankEmpty=false', ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: LARGEST_ANSWER },
  );

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const everyLine = (root, path) =>
  new Set(range(1, readFileSync(join(root, path), 'utf8').split('\n').length));

/** @returns {Map<string, Set<number>>} each changed file, relative to `root`, and its lines */
export function changedLines(root, base) {
  const from = base ?? branchBase(root);
  // With no context at all, git gives a new function the last lines of one like it above.
  const diff = git(
    root,
    ...['diff', '--unified=1', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'],
    ...['--find-renames', '--ignore-all-space', '--diff-filter=d', from, '--', '*.ts', '*.tsx'],
  );
  const lines = linesOfDiff(diff);
  const untracked = git(
    root,
    ...['ls-files', '-z', '--others', '--exclude-standard', '--', '*.ts', '*.tsx'],
  );
  for (const path of untracked.split('\0').filter(Boolean)) lines.set(path, everyLine(root, path));
  return new Map([...lines].filter(([path, changed]) => isProduction(path) && changed.size > 0));
}

export function linesOfDiff(diff) {
  const lines = new Map();
  let changed;
  let next;
  for (const line of diff.split('\n')) {
    const hunk = /^@@ -\S+ \+(\d+)/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
    } else if (line.startsWith('+++ b/')) {
      changed = new Set();
      // git ends a name that holds a space with a tab.
      lines.set(line.slice('+++ b/'.length).replace(/\t$/, ''), changed);
    } else if (line.startsWith('+')) {
      changed.add(next);
      next += 1;
    } else if (line.startsWith(' ')) {
      next += 1;
    }
  }
  return lines;
}

/** From `root`: `apps/api/src/a.ts` is every line of it, `…:12` that line, `…:12-20` those. */
export function namedLines(root, names) {
  const lines = new Map();
  for (const name of names) {
    const [, path, from, to] = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/.exec(name);
    const file = relative(root, resolve(root, path));
    if (!isProduction(file)) throw new Error(`${file} is not production TypeScript`);
    const every = everyLine(root, file);
    const named = from ? range(Number(from), Number(to ?? from)) : [...every];
    if (named.length === 0 || named.some((line) => !every.has(line))) {
      throw new Error(`${name} cannot be read: ${file} has ${counted(every.size, 'line')}`);
    }
    lines.set(file, new Set([...(lines.get(file) ?? []), ...named]));
  }
  return lines;
}
