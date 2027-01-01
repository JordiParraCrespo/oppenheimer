import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, linesIn } from '../support/harness.mjs';
import practice from './lost-focus-ring.mjs';

const CONTROL = 'packages/frontend/design-system/web/src/components/chip.tsx';

/** How many hits a button with these classes has. */
const hits = (className) =>
  linesIn(practice, CONTROL, `export const Chip = () => <button className=${className} />;`).length;

test('a control that removes the outline and says nothing of focus is a hit', () => {
  assert.equal(hits('"rounded-sm outline-none hover:bg-hover-surface"'), 1);
  assert.equal(hits('"rounded-sm outline-hidden active:scale-95"'), 1);
  assert.equal(hits('"size-4 outline-none data-checked:bg-accent-blue"'), 1);
});

test('an outline taken away on focus alone is taken away', () => {
  for (const removes of [
    'focus:outline-none',
    'focus-visible:outline-none',
    'focus:outline-hidden',
    'outline-0',
  ]) {
    assert.equal(hits(`"rounded-sm ${removes} hover:bg-hover-surface"`), 1, removes);
    assert.equal(hits(`"hover:text-fg ${removes} focus-visible:ring-2"`), 0, removes);
  }
  assert.equal(hits(`{cn('hover:text-fg', 'focus:outline-none')}`), 1);
  assert.equal(hits(`{cn('focus:outline-none hover:text-fg', on && 'focus-visible:ring-2')}`), 0);
});

test('the ring of a control of ours taken away is lost too', () => {
  const button = (className) =>
    linesIn(practice, CONTROL, `export const Save = () => <Button className="${className}" />;`);
  assert.deepEqual(button('focus-visible:ring-0'), [1]);
  assert.deepEqual(button('focus:ring-0'), [1]);
  assert.deepEqual(button('has-focus-visible:ring-0'), []);
});

test('a link and a trigger are controls whatever they look like', () => {
  for (const tag of ['a', 'button', 'summary', 'Link', 'SessionLink', 'Menu.Trigger', 'Button']) {
    const text = `export const Row = () => <${tag} className="block outline-none">{name}</${tag}>;`;
    assert.deepEqual(linesIn(practice, CONTROL, text), [1], tag);
  }
  assert.equal(hits('"outline-none" tabIndex={-1}'), 0);
  const box = (props) =>
    linesIn(
      practice,
      CONTROL,
      `export const Row = () => <div className="outline-none" ${props} />;`,
    );
  assert.deepEqual(box('tabIndex={0}'), [1], 'a tab stop is one, whatever its tag');
  assert.deepEqual(box('tabIndex={-1}'), []);
  assert.deepEqual(box(''), []);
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
  const isLeft = (element) => assert.deepEqual(linesIn(practice, CONTROL, element), []);
  isLeft('<input className="w-full bg-transparent outline-none placeholder:text-fg-subtle" />;');
  isLeft('<Popup className="rounded-md bg-popover shadow-popover outline-none" />;');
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
