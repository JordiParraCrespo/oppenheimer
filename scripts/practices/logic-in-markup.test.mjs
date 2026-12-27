import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './logic-in-markup.mjs';
import { hitsIn, linesIn } from './support/harness.mjs';

const SECTION = 'apps/web/src/features/hosts/sections/host-rows.tsx';

/** How many hits one piece of markup has. */
const hits = (markup) =>
  linesIn(practice, SECTION, `export function HostRows(props) {\n  return ${markup};\n}`).length;

test('a condition of three parts needs a name, in an attribute, a child or a return', () => {
  assert.equal(hits('<Button disabled={busy || (!ready && draft)} />'), 1);
  assert.equal(hits('<p>{open && rows.length > 0 && !searching ? <Rows /> : null}</p>'), 1);
  assert.equal(hits('<p>{open && rows.length > 0 && !searching && <Rows />}</p>'), 1);
  assert.equal(hits('open && ready && !searching ? <Rows /> : null'), 1);
});

test('what a chain draws at its end is not one of its conditions', () => {
  assert.equal(hits('<p>{open && ready && <Rows />}</p>'), 0);
  assert.equal(hits('<p>{open && ready && children}</p>'), 0);
  assert.equal(hits("<p className={cn('flex', open && ready && 'gap-2')} />"), 0);
  assert.equal(hits('<Menu data-dirty={dirty || hidden || undefined} />'), 0);
});

test('two conditions need a name when they pick between two values, not when they guard one', () => {
  assert.equal(hits("<Row detail={paused || !next ? t('paused') : when(next)} />"), 1);
  assert.equal(hits('<p>{open && ready ? <Rows /> : null}</p>'), 0);
  assert.equal(hits('<Row detail={open && ready ? name : undefined} />'), 0);
  assert.equal(hits('<Pick options={[...(open && ready ? [one] : [])]} />'), 0);
});

test('a check that only makes the next one safe to read is not a condition of its own', () => {
  assert.equal(hits("<Row detail={soul && !soul.isBlank ? t('kept') : t('blank')} />"), 0);
  assert.equal(hits('<p>{host && !host.online && waiting ? <Offline /> : null}</p>'), 0);
});

test('a list filtered or searched needs a name; drawing its rows does not', () => {
  assert.equal(hits('<Tile value={weeks.filter((week) => week.active).length} />'), 1);
  assert.equal(hits('<Row low={picked.length > 0 && picked.every((item) => item.low)} />'), 1);
  assert.equal(hits('<Button disabled={[busy, failed, hidden].some(Boolean)} />'), 1);
  assert.equal(hits('<ul>{hosts.map((host) => <Host key={host.id} host={host} />)}</ul>'), 0);
});

test('a line joined from parts chosen there needs a name; a plain one does not', () => {
  assert.equal(hits("<Row meta={[name, cut ? t('cut') : null].filter(Boolean).join(' · ')} />"), 1);
  assert.equal(hits("<Row meta={[name, email].filter(Boolean).join(' · ')} />"), 0);
});

test('a function called on the spot is work, whatever it holds', () => {
  assert.equal(hits('<p>{(() => { if (open) return one; return two; })()}</p>'), 1);
});

test('work inside work is one hit', () => {
  assert.equal(
    hits('<p>{ready && placed && !hosts.some(({ online }) => online) ? <None /> : null}</p>'),
    1,
  );
});

test('what a map draws for each row is markup too', () => {
  const rows = (row) => `<ul>{hosts.map((host) => ${row})}</ul>`;
  assert.equal(hits(rows('host.on && host.named && !host.hidden ? <Host /> : null')), 1);
  assert.equal(hits(rows('<Host off={host.gone || host.hidden || !host.named} />')), 1);
});

test('work above the return, in a handler or in an object that names it passes', () => {
  assert.deepEqual(
    linesIn(
      practice,
      SECTION,
      `export function HostRows({ hosts, open, busy }) {
        const nothingYet = open && !busy && hosts.length === 0;
        return (
          <Button
            disabled={nothingYet}
            onClick={() => {
              if (open && !busy && hosts.some((host) => host.online)) start();
            }}
          />
        );
      }
      const toRow = (host, waiting) => {
        return { icon: <Host />, unread: !waiting && host.unread && !host.hidden };
      };`,
    ),
    [],
  );
});

test('the console and its kit are read; their specs and the phone app are not', () => {
  const text = 'export const Save = () => <Button disabled={busy || failed || !ready} />;';
  const files = [
    'apps/web/src/features/hosts/components/save.tsx',
    'packages/frontend/web/src/platform/components/save.tsx',
    'apps/web/src/features/hosts/components/save.test.tsx',
    'apps/mobile/features/hosts/components/save.tsx',
  ];
  assert.deepEqual(hitsIn(practice, Object.fromEntries(files.map((path) => [path, text]))), [
    `${files[0]}:1`,
    `${files[1]}:1`,
  ]);
});
