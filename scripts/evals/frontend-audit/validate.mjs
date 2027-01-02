#!/usr/bin/env node
// Whether each case tests the prompt and not a script: it typechecks, and the
// mechanical checks fail only where the case's `mechanical` says they should.
// It asks no agent and needs nothing built.
//
//   node scripts/evals/frontend-audit/validate.mjs [--case <id>]
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { log, runBeside } from '../support/run.mjs';
import { Worktree } from '../support/worktree.mjs';
import { caseFiles, caseFolder, loadCases } from './cases.mjs';

/**
 * The mechanical checks, side by side, over the whole tree and over `files`.
 * `problem` reads the file a line of the check's output reports a problem in,
 * for the checks that read more than `files`.
 */
const CHECKS = [
  {
    id: 'typecheck',
    command: () => ['pnpm', ['--filter', '@oppenheimer/web', 'exec', 'tsc', '-b']],
    problem: (line) => inApp(/^(\S+?)\(\d+,\d+\): error /.exec(line)?.[1]),
  },
  {
    id: 'M-structure',
    command: () => ['node', ['scripts/checks/frontend/structure.mjs']],
    problem: (line) => /^\s*✖ ([^\s:]+)/.exec(line)?.[1],
  },
  {
    id: 'M-practices',
    command: () => ['node', ['scripts/checks/repo/practices.mjs', '--changed']],
    // `    <file>` above its lines, and `✗ <practice>: <file> is down to …`.
    problem: (line) =>
      /^ {4}(\S+\/\S+\.\w+)(?: {2}\(|$)/.exec(line)?.[1] ??
      /^✗ [\w-]+: (\S+) is down to /.exec(line)?.[1],
  },
  {
    id: 'M-arch',
    command: () => ['pnpm', ['--filter', '@oppenheimer/web', 'arch']],
    problem: (line) => inApp(/^\s*error [\w-]+: (\S+)/.exec(line)?.[1]),
  },
  {
    id: 'M-biome',
    command: (files) => ['pnpm', ['exec', 'biome', 'lint', '--error-on-warnings', ...files]],
  },
  {
    id: 'M-design',
    command: (files) => [
      'pnpm',
      [
        'exec',
        'oxlint',
        '-c',
        'packages/frontend/design-system/web/oxlint.design.json',
        '--deny-warnings',
        ...files,
      ],
    ],
  },
];

/** A path the app's own tools print from `apps/web`, from the repo's root. */
function inApp(path) {
  return path && join('apps/web', path);
}

/**
 * Which of the checks fail with the tree as it is, and the files each reports
 * a problem in; null for a check whose output does not say, file by file.
 */
async function mechanicalFailures({ root }, files) {
  const compiler = runBeside(
    'node',
    ['scripts/checks/frontend/react-compiler.mjs', '--json'],
    root,
  );
  const failed = await Promise.all(
    CHECKS.map(async ({ id, command, problem }) => {
      const { ok, out, tail } = await runBeside(...command(files), root);
      if (ok) return null;
      const named = problem ? out.split('\n').map(problem).filter(Boolean) : [];
      return { id, detail: tail, files: named.length > 0 ? named : null };
    }),
  );
  const { bailouts } = JSON.parse((await compiler).stdout);
  const own = bailouts.filter(({ file }) => files.includes(file));
  if (own.length > 0)
    failed.push({
      id: 'M-compiler',
      detail: own.map(({ file, line, reason }) => `${file}:${line} ${reason}`).join('\n'),
      files: own.map(({ file }) => file),
    });
  return failed.filter(Boolean);
}

/** Lays the cases over the worktree together, and runs the checks once. */
async function checkCases(worktree, cases) {
  worktree.clean();
  for (const { id, commit } of cases) worktree.commit(commit, [caseFolder(id)]);
  return mechanicalFailures(
    worktree,
    cases.flatMap(({ id }) => caseFiles(id)),
  );
}

async function problemsAlone(worktree, testCase) {
  const failed = await checkCases(worktree, [testCase]);
  const want = new Set(testCase.mechanical);
  const got = new Set(failed.map(({ id }) => id));
  return [
    ...failed.filter(({ id }) => !want.has(id)).map((f) => `unexpected ${f.id}:\n${f.detail}`),
    ...[...want].filter((id) => !got.has(id)).map((id) => `expected ${id} to fail, it passed`),
  ];
}

/**
 * The cases of a batch that fail exactly the checks they say they should, by
 * the files each failure names. The checks read the whole console, so one run
 * answers for every case laid over it. A failure that cannot be pinned on one
 * case answers for none.
 */
async function settledTogether(worktree, batch) {
  const failed = await checkCases(worktree, batch);
  const ownerOf = new Map(batch.flatMap(({ id }) => caseFiles(id).map((file) => [file, id])));
  const got = new Map(batch.map(({ id }) => [id, new Set()]));
  for (const { id, files } of failed) {
    if (!files?.every((file) => ownerOf.has(file))) return [];
    for (const file of files) got.get(ownerOf.get(file)).add(id);
  }
  const isAsSaid = ({ id, mechanical = [] }) =>
    got.get(id).size === mechanical.length && mechanical.every((check) => got.get(id).has(check));
  return batch.filter(isAsSaid).map(({ id }) => id);
}

/** Splits the cases so that no two in a batch write the same file. */
function batches(cases) {
  const split = [];
  for (const testCase of cases) {
    const files = caseFiles(testCase.id);
    let batch = split.find((b) => !files.some((file) => b.files.has(file)));
    if (!batch) {
      batch = { cases: [], files: new Set() };
      split.push(batch);
    }
    batch.cases.push(testCase);
    for (const file of files) batch.files.add(file);
  }
  return split.map((b) => b.cases);
}

/** What is wrong with each case, by its id. One that its batch does not settle runs alone, so what is said of it is its own. */
async function validate(worktree, cases) {
  const settled = new Set();
  for (const batch of batches(cases)) {
    if (batch.length === 1) continue;
    for (const id of await settledTogether(worktree, batch)) settled.add(id);
  }
  let bad = 0;
  for (const testCase of cases) {
    const { id, mechanical } = testCase;
    const problems = settled.has(id) ? [] : await problemsAlone(worktree, testCase);
    if (problems.length > 0) bad += 1;
    const intended = mechanical ? ` (fails ${mechanical.join(', ')} as intended)` : '';
    log(`${problems.length > 0 ? '✗' : '✓'} ${id}${intended}`);
    for (const problem of problems) log(problem.replace(/^/gm, '    '));
  }
  log(`\n${cases.length - bad}/${cases.length} fixtures valid`);
  return bad === 0;
}

const { values } = parseArgs({ options: { case: { type: 'string' } } });
const cases = loadCases().cases.filter(({ id }) => !values.case || id === values.case);
if (cases.length === 0) throw new Error(`No case named ${values.case}`);
const worktree = new Worktree({ commit: 'HEAD', packages: ['@oppenheimer/web'] });
try {
  process.exitCode = (await validate(worktree, cases)) ? 0 : 1;
} finally {
  worktree.remove();
}
