/**
 * An agent under test works in a checkout without the evals, and the practices run there at the end
 * of its task. Here the real command runs in a small repository whose ledgers count eval files.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { hideEvals } from './hide-evals.mjs';

/** As on a machine where git has no name for whoever commits. */
process.env.GIT_CONFIG_GLOBAL = devNull;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const ANSWERS = 'scripts/evals/one/run.mjs';

/** A throwaway checkout on a branch cut from `origin/main`, which has these files and the practices' command. */
function checkout(files) {
  const root = mkdtempSync(join(tmpdir(), 'hide-evals-'));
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
  for (const path of [
    '.agents/hooks',
    'packages/tsconfig/depcruise/api-modules.cjs',
    'scripts/checks/repo/practices.mjs',
    'scripts/practices/support',
  ])
    cpSync(join(ROOT, path), join(root, path), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'));
  write('.gitignore', 'node_modules\n');
  for (const [path, text] of Object.entries(files)) write(path, text);
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'feature');
  return { root, git, write };
}

/** A practice against `debugger` in the files whose path matches. */
const noDebuggerIn = (paths) => `export default {
  rule: 'README.md#Rules', fix: 'Take it out.', reads: (path) => ${paths}.test(path),
  on: { DebuggerStatement: (node, file) => file.hit(node, 'a debugger statement') },
};`;

// Regression: the agent was stopped at the end of its task for files that it had never seen.
test('the practices hold in a checkout without the evals, and nothing of the evals is in its diff', () => {
  const { root, git, write } = checkout({
    [ANSWERS]: 'debugger;\n',
    '.claude/settings.json': '{}',
    'src/a.mjs': 'debugger;\n',
    'scripts/practices/everywhere.mjs': noDebuggerIn(/^(src|scripts\/evals)\//),
    'scripts/practices/everywhere.ledger.json': JSON.stringify({ [ANSWERS]: 1, 'src/a.mjs': 1 }),
    'scripts/practices/in-evals.mjs': noDebuggerIn(/^scripts\/evals\//),
    'scripts/practices/in-evals.ledger.json': JSON.stringify({ [ANSWERS]: 1 }),
  });
  const assertPasses = (...command) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, command, {
      cwd: root,
      encoding: 'utf8',
    });
    assert.equal(status, 0, stdout + stderr);
  };

  // As on a machine that signs every commit and has a hook check it.
  git('config', 'commit.gpgsign', 'true');
  git('config', 'gpg.program', 'false');
  writeFileSync(join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });

  // An eval may turn hooks off in the checkout first, which is no change of the agent's either.
  write('.claude/settings.json', '{ "hooks": {} }');

  hideEvals(root);
  assert.equal(existsSync(join(root, ANSWERS)), false);
  assertPasses('scripts/checks/repo/practices.mjs', '--changed');
  // It reads the whole tree, and writes what it finds too high in a ledger.
  assertPasses('scripts/checks/repo/practices.mjs', '--shrink');
  assert.equal(git('status', '--porcelain'), '');
});

test('the evals are hidden in a commit from before the practices too', () => {
  const { root } = checkout({ [ANSWERS]: '' });
  rmSync(join(root, 'scripts/practices'), { recursive: true });
  hideEvals(root);
  assert.equal(existsSync(join(root, ANSWERS)), false);
});
