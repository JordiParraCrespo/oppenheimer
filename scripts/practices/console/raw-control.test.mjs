import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './raw-control.mjs';

const ROW = 'apps/web/src/hosts/screens/hosts-settings/host-row.tsx';

/** How many hits a console component that draws this has. */
const hits = (markup) => linesIn(practice, ROW, `export const Row = () => ${markup};`).length;

test('a control drawn from the bare element is a hit', () => {
  assert.equal(hits('<button type="button" onClick={onClear}>Clear</button>'), 1);
  assert.equal(hits('<input value={name} onChange={rename} />'), 1);
  assert.equal(hits('<select value={role}>{options}</select>'), 1);
  assert.equal(hits('<textarea value={note} onChange={write} />'), 1);
  assert.equal(hits('<table><tbody>{rows}</tbody></table>'), 1);
  assert.equal(hits('<dialog open>{question}</dialog>'), 1);
});

test('an alert or a tab built by hand is a hit; the role on a component of ours is not', () => {
  assert.equal(hits('<p role="alert" className="text-danger">{failure}</p>'), 1);
  assert.equal(hits('<div role="tab" tabIndex={0}>{label}</div>'), 1);
  assert.equal(hits('<ChipSelectEmpty role="alert">{failure}</ChipSelectEmpty>'), 0);
});

test('so is a switch, a tick, a choice or a picker told by its role alone', () => {
  assert.equal(hits('<span role="switch" aria-checked={on} onClick={flip} tabIndex={0} />'), 1);
  assert.equal(hits('<div role="checkbox" aria-checked={picked} />'), 1);
  assert.equal(hits('<div role="radio" aria-checked={picked} />'), 1);
  assert.equal(hits('<div role="combobox" aria-expanded={open} />'), 1);
  assert.equal(hits('<ul role="listbox">{options}</ul>'), 1);
  assert.equal(hits('<ChipSelectList role="listbox">{options}</ChipSelectList>'), 0);
});

test('the element a component is made of is not one drawn by hand', () => {
  assert.equal(hits('<Link render={<button type="button" />} onClick={open}>Open</Link>'), 0);
  assert.equal(hits('<Actions primary={{ render: <button type="submit" />, label }} />'), 0);
  assert.equal(hits('<Card footer={<button type="button">Open</button>} />'), 1);
});

test('the browser’s file picker has no component to use instead', () => {
  assert.equal(hits('<input ref={picker} type="file" hidden onChange={attach} />'), 0);
});

test('the note of an empty sidebar group dresses the button inside it', () => {
  const start = '{canStart ? <button type="button" onClick={start}>Start one</button> : null}';
  assert.equal(hits(`<SidebarEmptyRow>No sessions yet. ${start}</SidebarEmptyRow>`), 0);
});

test('the kit and the design system are where the element belongs', () => {
  const button = 'export const Chip = () => <button type="button" />;';
  assert.deepEqual(
    linesIn(practice, 'packages/frontend/design-system/web/src/components/chip.tsx', button),
    [],
  );
});
