import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { Checkout } from './checkout.mjs';

const root = mkdtempSync(join(tmpdir(), 'checkout with a space-'));
after(() => rmSync(root, { recursive: true, force: true }));
const write = (file, text = '') => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
};
const checkout = new Checkout(root);
execFileSync('git', ['init', '-q'], { cwd: root });
write('src/b.ts');
write('src/a/ñ.ts');
write('src/a.ts');
for (const folder of ['node_modules', 'dist', '.next', '.expo']) write(`src/${folder}/index.ts`);
write('src/build/index.ts');
write('.gitignore', 'ignored.ts\nnode_modules\ndist\n.next\n.expo\n');
write('ignored.ts');
checkout.git('add', '.');
write('src/new.ts');

test('what is directly in a folder is told apart: its files, and its folders', () => {
  const { files, folders } = checkout.entries('src');
  assert.deepEqual(files, ['a.ts', 'b.ts', 'new.ts']);
  assert.deepEqual(folders, ['.expo', '.next', 'a', 'build', 'dist', 'node_modules']);
});

test('the files under a folder are named from the root, in order, without what an install left', () => {
  assert.deepEqual(checkout.filesUnder('src'), [
    'src/a.ts',
    'src/a/ñ.ts',
    'src/b.ts',
    // A module of ours may have this name.
    'src/build/index.ts',
    'src/new.ts',
  ]);
  // Regression: a folder that a check reads was renamed, and the check passed over nothing.
  assert.throws(() => checkout.filesUnder('nowhere'), /ENOENT/);
});

// Regression: without `-z`, git quotes a name that is not ASCII, and the file is read by nobody.
test('what git tracks comes by its real name, and a file not yet added only when asked for', () => {
  const tracked = ['src/a.ts', 'src/a/ñ.ts', 'src/b.ts', 'src/build/index.ts'];
  assert.deepEqual(checkout.tracked(['src']), tracked);
  assert.deepEqual(checkout.tracked(), ['.gitignore', ...tracked]);
  assert.deepEqual(checkout.tracked(['*.ts'], { isNewIncluded: true }).sort(), [
    ...tracked,
    'src/new.ts',
  ]);
});

test('with no folder named, it is this repository, wherever node was started', (t) => {
  const from = process.cwd();
  t.after(() => process.chdir(from));
  process.chdir(root);
  assert.equal(new Checkout().json('package.json').name, 'oppenheimer');
});
