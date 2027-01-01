import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn, saidIn } from '../support/harness.mjs';
import practice from './press-inside-a-press.mjs';

const ROW = 'apps/web/src/hosts/screens/hosts-settings/host-row.tsx';
const drawing = (...lines) => `export const Row = () => (\n${lines.join('\n')}\n);`;
const at = (...lines) => linesIn(practice, ROW, drawing(...lines));

test('a menu, a switch or a button inside the link of its row is a hit, and says inside what', () => {
  const menu = '<DropdownMenuTrigger render={<IconButton aria-label={label} />} />';
  const row = ['<Link to="/hosts/$id">', '<span>{host.name}</span>', menu, '</Link>'];
  assert.deepEqual(at(...row), [4]);
  assert.deepEqual(saidIn(practice, { [ROW]: drawing(...row) }), [
    '`<DropdownMenuTrigger>` inside `<Link>`',
  ]);
  assert.deepEqual(at('<button type="button">', '<Switch checked={on} />', '</button>'), [3]);
  assert.deepEqual(
    at('<a href={url}>', '<div>{can ? <Button>View</Button> : null}</div>', '</a>'),
    [3],
  );
});

test('so is a menu, a picker or a field of a module, by the end of its name', () => {
  const inALink = (part) => at('<Link to="/bots/$id">', part, '</Link>');
  for (const part of ['<BotActionsMenu bot={bot} />', '<Input value={name} />', '<PlaceSelect />'])
    assert.deepEqual(inALink(part), [3], part);
  assert.deepEqual(at('<DisclosureTrigger>', '<FieldSelect />', '</DisclosureTrigger>'), [3]);
  // Once, and at the trigger, which is what is drawn.
  const menu = ['<DropdownMenu>', '<DropdownMenuTrigger />', '</DropdownMenu>'];
  assert.deepEqual(at('<Link to="/">', ...menu, '</Link>'), [4]);
  assert.deepEqual(inALink('<BotActivity bot={bot} />'), []);
});

test('the text of a row that opens is a button', () => {
  const row = [
    '<SettingsListRowOpen onClick={onOpen}>',
    '<IconButton />',
    '</SettingsListRowOpen>',
  ];
  assert.deepEqual(at(...row), [3]);
  assert.deepEqual(
    at('<SettingsListRow opens actions={<IconButton />}>', row[0], row[2], '</SettingsListRow>'),
    [],
  );
});

test('so is one handed to a part that draws it inside', () => {
  assert.deepEqual(at('<Button end={<IconButton />}>Open</Button>'), [2]);
  assert.deepEqual(at('<Link to="/">', '<Badge end={<IconButton />} />', '</Link>'), [3]);
});

test('its other actions beside the link that is stretched over the row are no hit', () => {
  assert.deepEqual(
    at(
      '<div className="relative">',
      '<Link to="/hosts/$id" className="after:absolute after:inset-0">{host.name}</Link>',
      '<IconButton aria-label={label} className="relative" />',
      '</div>',
    ),
    [],
  );
});

test('what a part is made of is one press, not two', () => {
  assert.deepEqual(at('<Button render={<Link to="/hosts" />}>Hosts</Button>'), []);
  assert.deepEqual(
    at('<DropdownMenuTrigger render={<IconButton />}><X /></DropdownMenuTrigger>'),
    [],
  );
  // The way to a tooltip on a button that is disabled.
  const told =
    '<TooltipTrigger render={<span />}>\n<Button disabled>Save</Button>\n</TooltipTrigger>';
  assert.deepEqual(at(told), []);
});

test('nor is what a handler builds for later, or a part that a function makes', () => {
  assert.deepEqual(at('<Button onClick={() => show(<Button>Undo</Button>)}>Delete</Button>'), []);
  const made = '<TooltipTrigger render={(props) => <span {...props} />}>';
  assert.deepEqual(at(made, '<Button disabled>Save</Button>', '</TooltipTrigger>'), []);
});

// Regression: it threw on an import of the icons that names none of them.
test('the icons can be imported under one name', () => {
  const text = (icons) =>
    `${icons}\nexport const Open = () => <Button><Icons.ExternalLink /></Button>;`;
  const from = "from '@oppenheimer/design-system-web/icons';";
  assert.deepEqual(linesIn(practice, ROW, text(`import * as Icons ${from}`)), []);
  assert.deepEqual(
    linesIn(practice, ROW, text("import '@oppenheimer/design-system-web/icons';")),
    [2],
  );
});

test('an icon called like a link is an icon', () => {
  const icon = "import { ExternalLink } from '@oppenheimer/design-system-web/icons';\n";
  const text = `${icon}export const Open = () => <Button>Open <ExternalLink /></Button>;`;
  assert.deepEqual(linesIn(practice, ROW, text), []);
  assert.deepEqual(linesIn(practice, ROW, text.replace('/icons', '')), [2]);
});

test('a press on the phone goes to the inner one, so it may have one', () => {
  const phone = 'apps/mobile/features/hosts/components/host-row.tsx';
  assert.deepEqual(linesIn(practice, phone, drawing('<Button>', '<Switch />', '</Button>')), []);
});
