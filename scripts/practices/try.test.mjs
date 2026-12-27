/**
 * What `try.mjs` says of a breach. Whoever reads there that a question is raised
 * writes in the map that the rule is held, so a wrong answer hides a hole.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { askedOf } from './try.mjs';

const SCRIPT = fileURLToPath(new URL('./try.mjs', import.meta.url));

const ABOUT_CLAIMS = { id: 'claims', paths: ['src/**/*.ts'], adds: '^claim\\(' };

function isAsked({ from, to }) {
  const before = from === undefined ? {} : { 'src/a.ts': from };
  const [asked] = askedOf({ 'src/a.ts': to }, before, [ABOUT_CLAIMS]);
  return asked?.files.includes('src/a.ts') === true;
}

test('a question is raised by a line that is new, and not by one that was there', () => {
  assert.equal(isAsked({ to: 'claim();\n' }), true, 'in a new file');
  assert.equal(isAsked({ from: 'read();\n', to: 'read();\nclaim();\n' }), true);
  assert.equal(isAsked({ from: 'claim();\n', to: 'claim();\nread();\n' }), false);
});

// Regression: the lines were compared as a set, so a breach that repeats a line or moves it raised nothing.
test('a line that is there a second time or in another place is a new one', () => {
  assert.equal(isAsked({ from: 'claim();\nread();\n', to: 'claim();\nread();\nclaim();\n' }), true);
  assert.equal(isAsked({ from: 'claim();\nread();\n', to: 'read();\nclaim();\n' }), true);
});

/** Runs the command on a folder with these files in it. */
function tryOut(files) {
  const folder = mkdtempSync(join(tmpdir(), 'breach-'));
  after(() => rmSync(folder, { recursive: true, force: true }));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  }
  return run(folder);
}

const run = (...args) => spawnSync('node', [SCRIPT, ...args], { encoding: 'utf8' });

test('each file is named with who refuses it, then each question that its new lines raise', () => {
  const { stdout } = tryOut({
    'apps/api/src/hosts/domain/nested.ts': 'export const a = b\n  ? 1\n  : c ? 2 : 3;\n',
    // As it is in the checkout, so none of its lines is new.
    'scripts/practices/try.mjs': readFileSync(SCRIPT, 'utf8'),
  });
  const [refused, ...asked] = stdout.split('\n? ');
  assert.equal(
    refused.trim(),
    `apps/api/src/hosts/domain/nested.ts
  ✗ nested-ternary, line 3: a ternary inside a ternary

scripts/practices/try.mjs
  no practice refuses it`,
  );
  const task = asked.find((question) => question.startsWith('change-does-what-was-asked: '));
  assert.match(
    task,
    /: apps\/api\/src\/hosts\/domain\/nested\.ts\n {2}Lay the task beside the change/,
  );
});

// What breaks this: a file is tried without the line that keeps a rule, and it seems that nobody asks about it.
test('a line that is missing raises the question about what it was there for', () => {
  const path = 'scripts/practices/try.mjs';
  const [last] = readFileSync(SCRIPT, 'utf8').match(/^.*isMain\(import.*$/m);
  const { stdout } = tryOut({ [path]: readFileSync(SCRIPT, 'utf8').replace(last, '{') });
  assert.match(stdout, new RegExp(`^\\? line-that-went-is-not-missed: ${path}$`, 'm'));
});

test('with nothing to try it says what to name, and does not answer that nobody refuses it', () => {
  for (const { status, stdout, stderr } of [run(), run('/nowhere'), run(SCRIPT), tryOut({})]) {
    assert.equal(status, 2);
    assert.equal(stdout, '');
    assert.match(stderr, /^Name a folder with a file in it\./);
  }
});
