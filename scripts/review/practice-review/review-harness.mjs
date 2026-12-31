/**
 * For the tests of the review step (`scripts/review/practice-review*.test.mjs`): a
 * throwaway checkout where the script runs as a person runs it, on questions and
 * jobs of the test's own, and what those tests write into it.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { inShell } from '../../practices/support/text.mjs';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
export const JOBS = 'scripts/practices/jobs';

/** A throwaway checkout on a branch cut from `origin/main`, which has these files, and the script run in it. */
export function checkout(files) {
  // With a space, which a shell takes for the end of a word.
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'practice review-')));
  after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], {
      cwd: root,
      encoding: 'utf8',
    });
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const commit = (message, ...paths) => {
    git('add', ...paths);
    git('commit', '-q', '-m', message);
  };
  const review = (...args) => {
    const { status, stdout, stderr } = spawnSync(
      'node',
      [join(root, 'scripts/review/practice-review.mjs'), ...args],
      { encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: devNull } },
    );
    return { status, said: stdout + stderr };
  };
  /** Runs the review that a message ends with, as its reader does, with this as the task. */
  const follow = (said, task) => {
    const [command] = /node scripts\/review\/practice-review\.mjs --task .*/.exec(said);
    return run(`cd ${inShell(root)} && ${command.replace(/<.*?>/, task)}`);
  };
  /** What is there to be read: the note of which review it belongs to is the script's own. */
  const written = () =>
    readdirSync(join(root, '.practices'))
      .filter((file) => file !== 'held-review.txt')
      .sort();
  const brief = (name = 'api') => readFileSync(join(root, `.practices/${name}.md`), 'utf8');
  /** Makes a branch cut from `main` whose change was reviewed, and its author's list of what was found. */
  const reviewed = (branch, text = code(40)) => {
    git('checkout', '-q', '-f', '-b', branch, 'main');
    write(CLAIMS, text);
    commit(branch, 'apps');
    const { status, said } = review('--task', `Do ${branch}.`);
    assert.equal(status, 0, said);
    write(FOUND, '- one: fixed\n');
  };

  for (const path of [
    '.agents/hooks',
    'packages/tsconfig/depcruise/api-modules.cjs',
    'scripts/checks/repo/practices.mjs',
    'scripts/lib',
    'scripts/review/practice-review',
    'scripts/review/practice-review.mjs',
    'scripts/practices/support',
    'scripts/review/stale-sentences',
    'scripts/review/stale-sentences.mjs',
  ])
    cpSync(join(ROOT, path), join(root, path), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  write('.gitignore', '.practices/\nnode_modules\n');
  for (const [path, text] of Object.entries(files)) write(path, text);
  git('init', '-q', '-b', 'main');
  // Regression: on a machine that shows a diff in a tool of its own, or in colour, no reviewer saw one.
  process.env.GIT_EXTERNAL_DIFF = 'true';
  git('config', 'color.ui', 'always');
  git('config', 'diff.renames', 'false');
  // `review` runs it on a machine where git has no name for whoever commits, and it is not to guess one.
  git('config', 'user.useConfigOnly', 'true');
  commit('init', '.');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'feature');
  return { root, git, write, commit, review, follow, written, brief, reviewed };
}

// In a shell, as the reviewer runs what the brief says.
export const run = (command) => execFileSync('bash', ['-c', command], { encoding: 'utf8' });

export const lines = (count, line) =>
  Array.from({ length: count }, (_, i) => `${line(i)}\n`).join('');
export const code = (count, name = 'n') => lines(count, (i) => `export const ${name}${i} = ${i};`);

export const HOSTS = 'apps/api/src/hosts/host.repository.ts';
export const CLAIMS = 'apps/api/src/hosts/claims.service.ts';
export const FOUND = '.practices/found.md';
/** A question about all of the API, for a checkout whose change is reviewed. */
export const ASKED = {
  'scripts/practices/questions/api.json': JSON.stringify([
    {
      id: 'claim-is-given-back',
      rule: 'rules/jobs.md#Claims',
      paths: ['apps/**/*.ts'],
      ask: 'Is each claim given back?',
    },
  ]),
  [`${JOBS}/the-fixes.md`]:
    '{{change}}\n\n## Found\n\n{{found}}\n\n## Since\n\n{{since}}\n\n- Open {{documents}}.\n\n3. Hold it. {{questions}}\n',
};

export const START = `node scripts/review/practice-review.mjs --task "<what was asked, in the person's words>"
On a branch cut from another than \`main\`, add: --base <that branch>
`;
/** What the script says on a branch, or `here`, where no review was started. */
export const noneOn = (where) =>
  `practice-review: no review was started ${where}. Start one: ${START}If it was reviewed in another checkout, and only a merge or a small fix came since: node scripts/review/practice-review.mjs --skip "<where it was reviewed, and what came since>"\n`;
