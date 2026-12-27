import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './icon-button-without-tooltip.mjs';
import { linesIn } from './support/harness.mjs';

const SECTION = 'apps/web/src/features/inbox/sections/answered-reader.tsx';
const at = (markup, path = SECTION) =>
  linesIn(practice, path, `export const A = () => (\n${markup}\n);`);

test('a button that is only an icon is a hit without a tooltip, however it is made', () => {
  const back = "aria-label={t('inbox.back')}";
  assert.deepEqual(at(`<IconButton ${back}><ChevronLeft /></IconButton>`), [2]);
  assert.deepEqual(at(`<Button size="icon-sm" ${back}><ChevronLeft /></Button>`), [2]);
  assert.deepEqual(
    at(`<DropdownMenuTrigger render={<IconButton ${back} />}><X /></DropdownMenuTrigger>`),
    [2],
  );
});

test('a title is its tooltip, on the button or on the part it is the render of', () => {
  const back = "t('inbox.back')";
  assert.deepEqual(at(`<IconButton aria-label={${back}} title={${back}}><X /></IconButton>`), []);
  assert.deepEqual(
    at(
      `<MenuTrigger title={${back}} render={<IconButton aria-label={${back}} />}><X /></MenuTrigger>`,
    ),
    [],
  );
  // The title of what stands around it says something else.
  assert.deepEqual(at(`<span title={name}><IconButton aria-label={${back}} /></span>`), [2]);
});

test('so is a TooltipTrigger, handed the button there or by name', () => {
  assert.deepEqual(
    at('<TooltipTrigger render={<IconButton aria-label={label} />}><X /></TooltipTrigger>'),
    [],
  );
  const byName = `
const button = <IconButton aria-label={label} />;
const told = <Tooltip><TooltipTrigger render={button} /></Tooltip>;`;
  assert.deepEqual(linesIn(practice, SECTION, byName), []);
});

test('a tooltip gives a screen reader no word for the button; a label, a title or hidden text does', () => {
  const told = (button, inside = '<X />') =>
    at(`<TooltipTrigger render={${button}}>${inside}</TooltipTrigger>`);
  assert.deepEqual(told('<IconButton onClick={close} />'), [2]);
  assert.deepEqual(told('<Button size="icon" onClick={close} />'), [2]);
  assert.deepEqual(told('<IconButton aria-label={label} />'), []);
  assert.deepEqual(told('<IconButton aria-labelledby={titleId} />'), []);
  assert.deepEqual(told('<IconButton title={label} />'), []);
  assert.deepEqual(told('<IconButton />', '<X /><span className="sr-only">{label}</span>'), []);
});

test('one that only holds a place while the page loads is left alone, and one that is busy is not', () => {
  assert.deepEqual(at('<IconButton aria-label={label} disabled><X /></IconButton>'), []);
  assert.deepEqual(at('<div inert><IconButton aria-label={label} /></div>'), []);
  assert.deepEqual(at('<IconButton aria-label={label} disabled={busy}><X /></IconButton>'), [2]);
});

test('a button with words, one that passes its props on, and the phone app are left alone', () => {
  assert.deepEqual(at('<Button size="sm">{label}</Button>'), []);
  assert.deepEqual(at('<IconButton {...props}><X /></IconButton>'), []);
  const phone = 'apps/mobile/features/inbox/components/head.tsx';
  assert.deepEqual(at('<IconButton aria-label={label} />', phone), []);
});
