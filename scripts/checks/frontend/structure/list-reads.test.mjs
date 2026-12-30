import assert from 'node:assert/strict';
import { test } from 'node:test';
import { listReadProblems } from './list-reads.mjs';

/**
 * Two pickers sent `{ limit: 100 }` and could not reach the 101st project, and
 * the Analytics sessions table paged in the browser a list the API capped at
 * 500. Both looked right on a stack of ten rows. These hold the client to
 * asking the API for pages.
 */

const kinds = (source) => listReadProblems(source).map((p) => p.kind);

test('a fixed limit sent to the API is reported, with the line it is on', () => {
  const source = 'const a = 1;\nawait api.findProjects({ query: { limit: 100 } });\n';
  assert.deepEqual(
    listReadProblems(source).map((p) => [p.line, p.kind]),
    [[2, 'fixed-limit']],
  );
});

test('a note within reach above says what keeps it small; one out of reach does not', () => {
  const near = [
    '// Bounded: at most one approval is pending, so the first answers',
    'const query = {',
    "  status: 'pending',",
    '  limit: 1,',
    '};',
  ].join('\n');
  assert.deepEqual(kinds(near), []);
  const far = [
    '// Bounded: at most one approval is pending',
    '',
    '',
    '',
    '',
    'f({ limit: 1 });',
  ].join('\n');
  assert.deepEqual(kinds(far), ['fixed-limit']);
});

test('a note that names no reason is not a reason', () => {
  assert.deepEqual(kinds('// Bounded: small\nf({ limit: 3 });'), ['fixed-limit']);
});

test('a limit from a constant or a caller is not fixed, and a comment is not code', () => {
  assert.deepEqual(kinds('f({ limit: PAGE_MAX });\nf({ limit });\n// e.g. { limit: 100 }\n'), []);
  assert.deepEqual(kinds('<ul>\n  {/* limit: 50 */}\n</ul>'), []);
});

test('slicing a page or an offset in the browser is reported, other slices are not', () => {
  assert.deepEqual(kinds('rows.slice((page - 1) * pageSize, page * pageSize)'), ['browser-paging']);
  assert.deepEqual(kinds('rows.slice(offset, offset + 20)'), ['browser-paging']);
  assert.deepEqual(kinds('text.slice(0, 40)\nbranch.slice(-12)\nname.slice(1)'), []);
});
