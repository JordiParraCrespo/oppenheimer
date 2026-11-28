import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check, findCopies, shares } from './check-duplication.mjs';

const body = (tag) =>
  Array.from({ length: 12 }, (_, i) => `  const v${i} = compute('${tag}', ${i});`).join('\n');

test('a run repeated across files is a copy, with the lines it covers in each', () => {
  // The budget exists to catch this: a block pasted into a second file.
  const { perFile, copies } = findCopies(
    [
      { path: 'apps/a/one.ts', text: `function one() {\n${body('x')}\n}` },
      { path: 'apps/b/two.ts', text: `function two() {\n${body('x')}\n}` },
    ],
    10,
  );
  assert.equal(copies.length, 1);
  assert.equal(copies[0].lines, 12);
  assert.deepEqual(copies[0].a, { path: 'apps/a/one.ts', from: 2, to: 13 });
  assert.equal(perFile.get('apps/b/two.ts').copied, 12);
});

test('blank lines, comments, imports and brackets copy nothing', () => {
  // Every file shares these; counting them would make any two files a copy.
  const shared = Array.from(
    { length: 15 },
    (_, i) => `import { x${i} } from 'y';\n// note\n\n});`,
  ).join('\n');
  const { copies, perFile } = findCopies(
    [
      { path: 'apps/a/one.ts', text: shared },
      { path: 'apps/b/two.ts', text: shared },
    ],
    10,
  );
  assert.deepEqual(copies, []);
  assert.equal(perFile.get('apps/a/one.ts').lines, 0);
});

test('a run shorter than the window is not a copy, and whitespace does not hide one', () => {
  const short = body('x').split('\n').slice(0, 9).join('\n');
  assert.deepEqual(
    findCopies(
      [
        { path: 'a.ts', text: short },
        { path: 'b.ts', text: short },
      ],
      10,
    ).copies,
    [],
  );
  const reindented = body('x').replace(/^ {2}/gm, '\t\t');
  assert.equal(
    findCopies(
      [
        { path: 'a.ts', text: body('x') },
        { path: 'b.ts', text: reindented },
      ],
      10,
    ).copies.length,
    1,
  );
});

test('tests and production are measured apart', () => {
  const { perFile } = findCopies(
    [
      { path: 'apps/a/__tests__/one.spec.ts', text: body('x') },
      { path: 'apps/a/two.spec.ts', text: body('x') },
      { path: 'apps/a/three.ts', text: body('y') },
    ],
    10,
  );
  const measured = shares(perFile);
  assert.equal(measured.tests.percent, 100);
  assert.equal(measured.production.percent, 0);
});

test('a share over its ceiling fails; one well under it says the ceiling can come down', () => {
  const measured = {
    production: { lines: 1000, copied: 20, percent: 2 },
    tests: { lines: 1000, copied: 10, percent: 1 },
  };
  const over = check(measured, { production: { maxPercent: 1.8 }, tests: { maxPercent: 1 } });
  assert.equal(over.failures.length, 1);
  assert.match(over.failures[0], /^production: 2% .* over the budget of 1.8%$/);
  const under = check(measured, { production: { maxPercent: 2 }, tests: { maxPercent: 2 } });
  assert.deepEqual(under.failures, []);
  assert.deepEqual(under.notes, ['tests: 1% against a budget of 2%; lower maxPercent to 1']);
});
