import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './look-prop.mjs';

const ROW = 'packages/frontend/design-system/web/src/components/routine-table.tsx';
const CARD = 'apps/web/src/hosts/screens/hosts-settings/host-card.tsx';

/** How many hits a component that takes these props has. */
const hits = (props) =>
  hitsIn(practice, { [CARD]: `export function HostCard(props: { ${props} }) { return null; }` })
    .length;

test('a tone, a size or classes for a part the caller passes are hits', () => {
  assert.equal(hits("note?: React.ReactNode; noteTone?: 'danger'"), 1);
  assert.equal(hits('leading: ReactNode; leadingSize?: Size'), 1);
  assert.equal(hits('meta?: React.ReactNode; metaClassName?: string'), 1);
});

test('a switch for how a part looks is a hit; the state the part is in is not', () => {
  assert.equal(hits('statusNote?: React.ReactNode; statusNoteFailing?: boolean'), 1);
  assert.equal(hits('fix?: React.ReactNode; fixOpen?: boolean'), 0);
  assert.equal(hits('action?: React.ReactNode; actionPending?: boolean'), 0);
});

test('a part called by its last word is still that part', () => {
  assert.equal(hits("statusNote?: React.ReactNode; noteTone?: 'danger'"), 1);
});

test("a component's own look, another part and a part's words pass", () => {
  assert.equal(hits("children: React.ReactNode; tone?: 'danger'; size?: Size; dense?: boolean"), 0);
  assert.equal(hits('next: React.ReactNode; nextRelative?: React.ReactNode'), 0);
  assert.equal(hits('priority?: React.ReactNode; priorityLabel?: string'), 0);
  assert.equal(hits('action?: React.ReactNode; actions?: boolean'), 0);
});

test('an interface and a type written beside the component are read too', () => {
  const text = `interface CardProps { note: React.ReactNode; noteTone?: 'danger' }
type RowProps = React.ComponentProps<'div'> & {
  note: React.ReactNode;
  noteTone?: 'danger';
};`;
  assert.deepEqual(hitsIn(practice, { [CARD]: text }), [`${CARD}:1`, `${CARD}:4`]);
});

test('a component of the design system is read as any other', () => {
  const text = `function RoutineTableRow(props: { statusNote?: React.ReactNode; statusNoteTone?: 'danger' }) {}`;
  assert.deepEqual(hitsIn(practice, { [ROW]: text }), [`${ROW}:1`]);
});
