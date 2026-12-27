import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './lost-focus-ring.mjs';
import { hitsIn, linesIn } from './support/harness.mjs';

const CONTROL = 'packages/frontend/design-system/web/src/components/chip.tsx';

/** How many hits a button with these classes has. */
const hits = (className) =>
  linesIn(practice, CONTROL, `export const Chip = () => <button className=${className} />;`).length;

test('a control that removes the outline and says nothing of focus is a hit', () => {
  assert.equal(hits('"rounded-sm outline-none hover:bg-hover-surface"'), 1);
  assert.equal(hits('"rounded-sm outline-hidden active:scale-95"'), 1);
  assert.equal(hits('"size-4 outline-none data-checked:bg-accent-blue"'), 1);
});

test('an outline asked for on focus never shows beside outline-none', () => {
  assert.equal(hits('"outline-none focus-visible:outline-2 focus-visible:outline-ring"'), 1);
  assert.equal(hits("{cn('outline-none', 'focus-visible:outline-2')}"), 1);
  assert.equal(hits('"outline-none focus-visible:outline-2 focus-visible:outline-solid"'), 0);
});

test('a ring of its own shows, in the same string or beside it', () => {
  assert.equal(hits('"outline-none hover:text-fg focus-visible:ring-2"'), 0);
  assert.equal(hits("{cn('outline-none hover:text-fg', on && 'focus-visible:ring-2')}"), 0);
});

test('each look of a control is read on its own', () => {
  const looks = `{small
    ? 'outline-none focus-visible:outline-2'
    : 'outline-none focus-visible:ring-3'}`;
  assert.equal(hits(looks), 1);
});

test('the variants of a control are its classes too', () => {
  const variants = (focus) => `const chip = cva('outline-none ${focus}', {
  variants: { interactive: { true: 'hover:bg-hover-surface' } },
});`;
  assert.deepEqual(linesIn(practice, CONTROL, variants('')), [1]);
  assert.deepEqual(linesIn(practice, CONTROL, variants('focus-visible:ring-2')), []);
});

test("a field, a popup and a menu's row are not controls that lose their ring", () => {
  assert.equal(hits('"w-full bg-transparent outline-none placeholder:text-fg-subtle"'), 0);
  assert.equal(hits('"rounded-md bg-popover shadow-popover outline-none"'), 0);
  assert.equal(hits('"outline-none hover:text-fg data-highlighted:bg-hover-surface"'), 0);
});

test('a control whose part draws the ring passes', () => {
  const tab = `export const Tab = () => (
  <button className="group/tab outline-none">
    <span className="group-hover/tab:bg-hover-surface group-focus-visible/tab:outline-2" />
  </button>
);`;
  assert.deepEqual(hitsIn(practice, { [CONTROL]: tab }), []);
});
