import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './record-decided-twice.mjs';
import { hitsIn } from './support/harness.mjs';

const ENTITY = 'packages/frontend/consumer/src/modules/hosts/host.entity.ts';
const PICKER = 'apps/web/src/features/sessions/lib/session-options.ts';
const ROW = 'apps/web/src/features/hosts/sections/host-row.tsx';

const HOST = `export class HostEntity {
  constructor(readonly name: string, readonly online: boolean, readonly onHold: boolean) {}
  get isIdle(): boolean { return true; }
}`;

const hits = (picker, row) => hitsIn(practice, { [ENTITY]: HOST, [PICKER]: picker, [ROW]: row });
const both = [`${ROW}:1`, `${PICKER}:1`];

test('finds one condition in two files, whatever the record is called there and in whatever order', () => {
  const picker = 'const free = rows.filter((row) => row.online && !row.onHold);';
  const samples = [
    'const canStart = host.online && !host.onHold;',
    'const canStart = !host?.onHold && host?.online;',
    'const canStart = isOwner || (host.online && !host.onHold && isReady);',
    'const canStart = host.online && (isReady && !host.onHold);',
  ];
  for (const sample of samples) assert.deepEqual(hits(picker, sample), both);
});

test('reads a getter as a fact, and what a fact is compared with as part of it', () => {
  const mine = "const rest = host.isIdle || host.name === 'mac';";
  assert.deepEqual(hits(mine, mine), both);
  assert.deepEqual(hits(mine, "const rest = host.isIdle || host.name === 'pc';"), []);
});

test('leaves alone a condition only one file has, or one joined the other way', () => {
  const free = 'const free = host.online && !host.onHold;';
  assert.deepEqual(hits(free, 'const row = host.name;'), []);
  assert.deepEqual(hits(`${free}\n${free}`, ''), []);
  assert.deepEqual(hits(free, 'const free = host.online || !host.onHold;'), []);
});

test('leaves alone one fact of a record, and one fact each of two', () => {
  // A file is only read for a condition on two facts, so each has one of its own.
  const own = (name) => `const rest = host.isIdle || host.name === '${name}';`;
  for (const condition of ['host.online && isOpen', 'host.online && !other.onHold']) {
    const line = `const isShown = ${condition};\n`;
    assert.deepEqual(hits(line + own('mac'), line + own('pc')), []);
  }
});

test('leaves alone what is no record of the product: an event, a socket', () => {
  const samples = [
    'if (event.metaKey || event.ctrlKey) return;',
    'if (socket.isOpen && socket.isReady) return;',
  ];
  const socket = {
    'packages/frontend/core/src/live/live-socket.ts':
      'export class LiveSocket {\n  isOpen = false;\n  isReady = false;\n}',
  };
  for (const sample of samples) {
    const files = { ...socket, [ENTITY]: HOST, [PICKER]: sample, [ROW]: sample };
    assert.deepEqual(hitsIn(practice, files), []);
  }
});

test('leaves the API alone: its hosts are its own', () => {
  const free = 'const free = host.online && !host.onHold;';
  const api = 'apps/api/src/hosts/domain/host-start.policy.ts';
  assert.deepEqual(hitsIn(practice, { [ENTITY]: HOST, [ROW]: free, [api]: free }), []);
});
