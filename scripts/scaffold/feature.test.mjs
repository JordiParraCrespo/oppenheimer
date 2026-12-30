import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, globSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const SCRIPT = 'scripts/scaffold/feature.mjs';

// Nothing else compiles the templates, so a part that its package drops would first show in
// somebody's new module.
test('a new module compiles with what the packages export', (t) => {
  // The script writes into the repository it lies in: here one with a module `things`, and our
  // packages.
  const repo = mkdtempSync(join(tmpdir(), 'scaffold-feature-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  for (const path of [SCRIPT, 'scripts/lib'])
    cpSync(join(ROOT, path), join(repo, path), { recursive: true });
  mkdirSync(join(repo, 'packages/frontend/consumer/src/modules/things'), { recursive: true });
  mkdirSync(join(repo, 'apps/web'), { recursive: true });
  for (const path of ['node_modules', 'apps/web/node_modules'])
    symlinkSync(join(ROOT, path), join(repo, path));
  execFileSync(process.execPath, [join(repo, SCRIPT), '--app', 'web', '--module', 'things']);

  const files = globSync(join(repo, 'apps/web/src/**/*.tsx'));
  assert.equal(files.length, 2);
  const program = ts.createProgram(files, { jsx: ts.JsxEmit.ReactJSX });
  const problems = files
    .flatMap((file) => ts.getPreEmitDiagnostics(program, program.getSourceFile(file)))
    .map(({ messageText }) => ts.flattenDiagnosticMessageText(messageText, '\n'));
  assert.deepEqual(problems, []);
});
