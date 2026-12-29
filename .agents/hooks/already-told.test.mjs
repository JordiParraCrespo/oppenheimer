// What a report says that a session was not told yet (`already-told.mjs`). Each case is two texts,
// and what is new in the second. When a check runs, and which session hears of it, is in
// `arch-check.test.mjs`.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { capped, newsIn } from './already-told.mjs';

/** The practices' report on these lines, given as `file:line`. */
const practices = (...hits) =>
  [
    '✗ a-practice: write it so',
    ...hits.map((hit) => `    ${hit.replace(':', '\n      line ')}: a nested ternary`),
  ].join('\n');

/** What a session is shown of `second` that was told `first`. */
const newIn = (first, second) => newsIn(second, newsIn(first, []).unsaid).news.join('\n');

describe('what is new in a report', () => {
  const nothingNew = {
    'the line moved': [practices('scripts/a.mjs:4'), practices('scripts/a.mjs:9')],
    'the one above it is mended': [
      'API: 2 problems\n  ✖ a handler\n  ✖ a port',
      'API: 1 problem\n\n  ✖ a port',
    ],
    'the first of two breaches is mended': [
      '\n  error no-way: a\n    Another way.\n  error no-way: b\n    Another way.\n\n2 errors',
      '\n  error no-way: b\n    Another way.\n\n1 errors',
    ],
    'a build fails again, by another id, in less time and with more to build': [
      '• Packages in scope: x\nx:build: cache miss, executing 0123456789abcdef\n Time:  2m38.194s',
      '• Packages in scope: x, y\nx:build: cache miss, executing fedcba9876543210\n Time:  14.256s',
    ],
  };
  for (const [what, [first, second]] of Object.entries(nothingNew))
    it(`is nothing where ${what}`, () => assert.equal(newIn(first, second), ''));

  it('is another file, below the practice that it breaks', () => {
    const second = practices('scripts/a.mjs:4', 'scripts/b.mjs:1');
    assert.equal(newIn(practices('scripts/a.mjs:4'), second), practices('scripts/b.mjs:1'));
  });

  it('is the same words about another line of the same file', () => {
    const second = practices('scripts/a.mjs:4', 'scripts/a.mjs:7');
    assert.equal(newIn(practices('scripts/a.mjs:4'), second), practices('scripts/a.mjs:7'));
  });

  it('is the same words about another practice', () => {
    const first = practices('scripts/a.mjs:4');
    const another = first.replace('a-practice', 'another-practice');
    assert.equal(newIn(first, `${first}\n${another}`), another);
  });

  it('is shown without what was known before it and behind it', () => {
    const known = ['scripts/b.mjs:1', 'scripts/b.mjs:2', 'scripts/b.mjs:3'];
    const second = practices('scripts/a.mjs:4', ...known, 'scripts/c.mjs:5');
    const news = practices('scripts/a.mjs:4', 'scripts/c.mjs:5');
    assert.equal(newIn(practices(...known), second), news);
  });
});

describe('a report that is too long to show whole', () => {
  const lines = (count) => Array.from({ length: count }, (_, at) => `line ${at + 1}`);
  const inShort = (report, news) => capped(report.join('\n'), news, 'node x.mjs').split('\n');

  it('is shown whole up to thirty lines, whatever is new in it', () => {
    assert.deepEqual(inShort(lines(30), []), lines(30));
  });

  it('is cut to the first thirty of what is new, with how to read the rest', () => {
    const more = (count) => `… and ${count} more lines. All of them: node x.mjs`;
    assert.deepEqual(inShort(lines(42), lines(42)), [...lines(30), more(12)]);
    assert.deepEqual(inShort(lines(42), ['line 40']), ['line 40', more(41)]);
  });
});
