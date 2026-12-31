import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { ROOT } from '../../lib/checkout.mjs';

const SDK = 'packages/evals-sdk';
/** The links in it lead back to the packages of this checkout, whatever is built there. */
const isInstalled = (path) => path.includes('node_modules');

/**
 * A repository of its own for the test of an eval, with our copies of `paths` and what every eval
 * imports. The SDK is compiled into it: such a test runs before any build. `commands` are scripts
 * that stand in for `pnpm` or `claude`.
 */
export function evalRepository(t, { paths, commands }) {
  const root = mkdtempSync(join(tmpdir(), 'eval-repository-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  execFileSync('git', ['init', '--quiet'], { cwd: root });
  for (const path of ['.agents/hooks', 'scripts/lib', 'scripts/evals/support', ...paths])
    cpSync(join(ROOT, path), join(root, path), {
      recursive: true,
      filter: (from) => !isInstalled(from.slice(ROOT.length)),
    });
  const sdk = join(root, 'node_modules/@oppenheimer/evals-sdk');
  cpSync(join(ROOT, SDK, 'package.json'), join(sdk, 'package.json'));
  const compile = ['--project', join(ROOT, SDK, 'tsconfig.json'), '--outDir', join(sdk, 'dist')];
  execFileSync(join(ROOT, SDK, 'node_modules/.bin/tsc'), compile);
  const bin = join(root, 'bin');
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  for (const [name, script] of Object.entries(commands)) {
    write(`bin/${name}`, `#!/bin/sh\n${script}\n`);
    chmodSync(join(bin, name), 0o755);
  }
  const as = ['-c', 'user.name=eval', '-c', 'user.email=eval@local', '-c', 'commit.gpgsign=false'];
  const commit = () => {
    execFileSync('git', ['add', '.'], { cwd: root });
    execFileSync('git', [...as, 'commit', '--quiet', '--message', 'the start'], { cwd: root });
  };
  return { root, write, commit, env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } };
}
