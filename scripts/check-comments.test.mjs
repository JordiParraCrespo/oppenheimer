/**
 * The comment standard, rule by rule, against trees built for the purpose:
 * for each `kind`, the shape it exists to catch and the near miss it must
 * let through. A rule that stops catching lets the slop back in unseen; one
 * that cries wolf at an RFC's section or a key name gets switched off.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkComments, hitsIn } from './check-comments.mjs';

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** Build a tree from a {path: contents} map. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-comments-'));
  roots.push(root);
  for (const [path, contents] of Object.entries(files)) {
    const full = join(root, path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, contents);
  }
  return root;
}

/** The `line kind` of every hit in one file of a production area. */
function hits(contents, path = 'apps/api/src/thing.ts') {
  return checkComments(tree({ [path]: contents })).hits.map((hit) => `${hit.line} ${hit.kind}`);
}

test('stacked-doc: a doc right on another doc is flagged at the first', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '/** What the deleted helper did. */',
        '/** What b is. */',
        'export const b = 2;',
      ].join('\n'),
    ),
    ['2 stacked-doc'],
  );
});

test("stacked-doc: the file's header comment followed by a doc passes", () => {
  assert.deepEqual(
    hits(
      ['/**', ' * What this file is for.', ' */', '/** What b is. */', 'export const b = 2;'].join(
        '\n',
      ),
    ),
    [],
  );
});

test('stacked-doc: an overview after the imports, set off by a blank line, passes', () => {
  assert.deepEqual(
    hits(
      [
        "import { z } from 'zod';",
        '/** What this file holds. */',
        '',
        '/** What b is. */',
        'export const b = z.string();',
      ].join('\n'),
    ),
    [],
  );
});

test('stacked-doc: two docs with code between them pass', () => {
  assert.deepEqual(
    hits('export const a = 1;\n/** A. */\nconst b = 1;\n/** C. */\nconst c = b;\n'),
    [],
  );
});

test('divider: a rule line and a label wrapped in rules are flagged, with the label kept', () => {
  const root = tree({
    'scripts/tool.mjs': [
      'export const a = 1;',
      '// --- Hosts ---',
      '// ====',
      '/* ──── */',
      '// -- At firing ------------------',
    ].join('\n'),
  });
  const found = checkComments(root).hits;
  assert.deepEqual(
    found.map((hit) => `${hit.line} ${hit.kind}`),
    ['2 divider', '3 divider', '4 divider', '5 divider'],
  );
  assert.match(found[0].message, /\/\/ Hosts$/);
  assert.match(found[3].message, /\/\/ At firing$/);
});

test('divider: a plain heading, a markdown rule and a flag pass', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '// Hosts',
        '/**',
        ' * A note.',
        ' * ---',
        ' * - a list item',
        ' */',
        '// --verbose prints more',
        'const b = 1;',
      ].join('\n'),
    ),
    [],
  );
});

test('finding-code: a review finding code in a comment is flagged', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '/** Recorded so a stranger is visible (F5). */',
        "// F7's fix: bounded here.",
        '// F12: the source IP is shown.',
        'const b = 1;',
      ].join('\n'),
    ),
    ['2 finding-code', '3 finding-code', '4 finding-code'],
  );
});

test('finding-code: a key name, a hex colour and a desktop file pass', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '// A press as xdotool takes it: ctrl+shift+F5.',
        '// The refresh key, F5, reloads.',
        '// Background #F5F5F5.',
        'const b = 1;',
      ].join('\n'),
    ),
    [],
  );
  // oppenheimer:begin runner
  assert.deepEqual(
    hits(
      '// f-key is its own keysym (f5 is F5).\nvar x = 1\n',
      'apps/runner/internal/desktop/keys.go',
    ),
    [],
  );
  // oppenheimer:end runner
});

test('note-section: a section of one of our notes is flagged', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '/** A bot drives a browser (`bots.md` §3). */',
        '// As §4.2 says.',
        'const b = 1;',
      ].join('\n'),
    ),
    ['2 note-section', '3 note-section'],
  );
});

test("note-section: an RFC's section and a URL's pass", () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '// Problem details are RFC 7807 §4.2.',
        '// https://example.com/spec §3 says so.',
        '// Per OpenID Connect Core §3.1.3.7.',
        'const b = 1;',
      ].join('\n'),
    ),
    [],
  );
});

test('decision-date: a bare date standing in for a reason is flagged', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        '/** A project may hold none (2026-10-14). */',
        '// The row menu, as the 2026-10-13 frames draw it.',
        '// The bound was raised on 2026-10-26.',
        '// No step limit since 2026-11-09.',
        'const b = 1;',
      ].join('\n'),
    ),
    ['2 decision-date', '3 decision-date', '4 decision-date', '5 decision-date'],
  );
});

test('decision-date: a date outside data was read, a URL, code and the epoch pass', () => {
  assert.deepEqual(
    hits(
      [
        'export const a = 1;',
        "// The feed's conventions, read 2026-11-29.",
        '// As checked against the vendor documents',
        '// on 2026-11-29: the fixtures are those days.',
        '// See https://example.com/2026-10-14/notes.',
        '// Call it as `since(2026-10-14)`.',
        '// Days since 1970-01-01.',
        'const b = 1;',
      ].join('\n'),
    ),
    [],
  );
});

test('a comment marker inside a string or JSX text is not a comment', () => {
  assert.deepEqual(
    hits(
      [
        "export const a = '// ---- not a divider ----';",
        'export const b = `F5 (2026-10-14) §3`;',
        'export const C = () => <p>// ==== text ====</p>;',
      ].join('\n'),
      'apps/api/src/thing.tsx',
    ),
    [],
  );
  // oppenheimer:begin runner
  assert.deepEqual(
    hits('package x\n\nvar a = "// ----"\nvar b = `\n// ====\n`\n', 'packages/go/x/x.go'),
    [],
  );
  // oppenheimer:end runner
});

test('a JSX comment and a Go comment are read', () => {
  assert.deepEqual(
    hits(
      'export const C = () => (\n  <div>\n    {/* ---- Hosts ---- */}\n  </div>\n);\n',
      'apps/api/src/c.tsx',
    ),
    ['3 divider'],
  );
  // oppenheimer:begin runner
  assert.deepEqual(hits('package x\n\n// ------------\nvar a = 1\n', 'apps/runner/x.go'), [
    '3 divider',
  ]);
  // oppenheimer:end runner
});

test('tests, migrations, generated files and files outside the areas are not read', () => {
  const slop = 'export const a = 1;\n// ==========\n';
  const root = tree({
    'apps/api/src/a.spec.ts': slop,
    'apps/api/src/__tests__/b.ts': slop,
    'apps/api/src/x/database/migrations/1-Add.ts': slop,
    'apps/api/src/routes.gen.ts': slop,
    // oppenheimer:begin web|mobile
    'packages/frontend/api-client/src/generated/sdk.ts': slop,
    // oppenheimer:end web|mobile
    'apps/api/src/c.ts': `// This file is auto-generated. Do not edit.\n${slop}`,
    'scripts/evals/bot-x/cases/one.ts': slop,
    // oppenheimer:begin runner
    'apps/runner/x_test.go': 'package x\n// ==========\n',
    // oppenheimer:end runner
    'apps/api/node_modules/y/index.ts': slop,
    'tools/z.ts': slop,
    'apps/api/src/clean.ts': 'export const a = 1;\n',
  });
  assert.deepEqual(checkComments(root), { files: ['apps/api/src/clean.ts'], hits: [] });
});

test('the CLI prints file:line kind message and exits 1, or says how many files are clean', () => {
  const script = fileURLToPath(new URL('./check-comments.mjs', import.meta.url));
  const dirty = tree({ 'scripts/a.mjs': 'export const a = 1;\n// ====\n' });
  const failed = spawnSync(process.execPath, [script, '--root', dirty], { encoding: 'utf8' });
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /^scripts\/a\.mjs:2 {2}divider {2}a rule line/);
  const clean = tree({ 'scripts/a.mjs': '// Hosts\nexport const a = 1;\n' });
  const passed = spawnSync(process.execPath, [script, '--root', clean], { encoding: 'utf8' });
  assert.equal(passed.status, 0);
  assert.equal(passed.stdout.trim(), 'Comment standard: 1 files clean');
});

test('a dated observation in an eval is the record, not a stand-in for a reason', () => {
  const text = '// On 2026-11-12 the owner saw the bot answer twice.\nexport const x = 1;\n';
  assert.deepEqual(
    hitsIn(text, 'scripts/evals/bot-launch/run.ts').map((h) => h.kind),
    [],
  );
  assert.deepEqual(
    hitsIn('// Raised (2026-10-26).\nexport const x = 1;\n', 'apps/api/src/x.ts').map(
      (h) => h.kind,
    ),
    ['decision-date'],
  );
});

test("a vendor's announced date is a fact about the world, not a decision date", () => {
  assert.deepEqual(
    hitsIn(
      '/** Google retires it on 2026-12-15 and sends its requests to Carbon. */\nexport const a = 1;\n',
      'packages/shared/src/x.ts',
    ).map((h) => h.kind),
    [],
  );
});

test('a comment alone in a body, class, object or array is read', () => {
  assert.deepEqual(
    hits(
      [
        'export function f() {',
        '  // ====',
        '}',
        'export class K {',
        '  // ----',
        '}',
        'export const o = {',
        '  // ~~~~',
        '};',
        'export const a = [',
        '  // ****',
        '];',
      ].join('\n'),
      'apps/api/src/empty.ts',
    ),
    ['2 divider', '5 divider', '8 divider', '11 divider'],
  );
});
