import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './misplaced-go-doc.mjs';

const lines = (text) => linesIn(practice, 'apps/runner/internal/link/link.go', text);

test('a comment about one function and on another is a hit, with the comment of the other under it or not', () => {
  const close =
    '// Close ends the link,\n// once.\nfunc (l *Link) Dial() {}\n\nfunc (l *Link) Close() {}\n';
  assert.deepEqual(lines(close), [1]);
  const both =
    '// Close ends the link.\n// Limit is in bytes.\nconst Limit = 1\n\nfunc Close() {}\n';
  assert.deepEqual(lines(both), [1]);
});

test('a comment on what it names passes, and so does one that begins with no name', () => {
  assert.deepEqual(lines('// Close ends the link.\nfunc Close() {}\n\nfunc Dial() {}\n'), []);
  assert.deepEqual(lines('// Both ends hold it.\nfunc Close() {}\n\nfunc Dial() {}\n'), []);
});

test('the name in prose, or of something in another file, is not a subject', () => {
  const generation = '// ID generation: 12 characters.\nvar encoding = 1\n\ntype ID string\n';
  assert.deepEqual(lines(generation), []);
  assert.deepEqual(lines('// Restart keeps its folder.\nfunc TestRestart() {}\n'), []);
});
