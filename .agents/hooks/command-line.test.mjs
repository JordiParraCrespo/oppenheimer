// The scripts that an agent is told to start, called with `--help` and with a flag that they do
// not know, which would otherwise start work that nobody asked for. `scripts/ci/local.mjs` has
// this case in its own test, in a checkout where it cannot start the pipeline.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

const start = (script, ...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(ROOT, script), ...args], {
    cwd: ROOT,
    input: '',
    encoding: 'utf8',
  });
  return { status, stdout, stderr };
};

for (const script of [
  '.agents/hooks/rules-first.mjs',
  'scripts/checks/repo/practices.mjs',
  'scripts/evals/record.mjs',
  'scripts/review/practice-review.mjs',
  'scripts/checks/repo/rules-held.mjs',
  'scripts/review/stale-sentences.mjs',
  'scripts/review/tests-prove.mjs',
])
  describe(script, () => {
    const help = start(script, '--help');

    it('says how it is called, and does nothing', () => {
      assert.deepEqual({ ...help, stdout: '' }, { status: 0, stdout: '', stderr: '' });
      assert.ok(help.stdout.includes(`node ${script}`), help.stdout);
    });

    it('does so through `pnpm <script> --`, which hands the dashes on', () => {
      assert.deepEqual(start(script, '--', '--help'), help);
    });

    it('refuses a flag that it does not know, with what is wrong and how it is called', () => {
      assert.deepEqual(start(script, '--drity'), {
        status: 2,
        stdout: '',
        stderr: `Unknown option '--drity'\n\n${help.stdout}`,
      });
    });
  });
