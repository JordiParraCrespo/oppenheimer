import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './member-read-by-specs-alone.mjs';

const HOSTS = 'packages/frontend/consumer/src/modules/hosts';
const ENTITY = `${HOSTS}/host.entity.ts`;
const ROW = 'apps/web/src/hosts/screens/hosts-settings/host-row.tsx';

const host = (member) => `export class HostEntity {\n  ${member}\n}`;
const batteryLow = host('get batteryLow(): boolean { return this.charge < 20; }');

const hits = (files) => hitsIn(practice, files);

test('finds a getter that a spec alone reads, and a method that nobody calls', () => {
  const spec = 'expect(host.batteryLow).toBe(true);';
  assert.deepEqual(
    hits({ [ENTITY]: batteryLow, [`${HOSTS}/__tests__/host.entity.spec.ts`]: spec }),
    [`${ENTITY}:2`],
  );
  const task = 'apps/api/src/tasks/domain/task.entity.ts';
  assert.deepEqual(hits({ [task]: host('reopen(at: Date): void {}') }), [`${task}:2`]);
});

test('counts what production code reads, with a dot or without', () => {
  const reads = [
    'const tone = host.batteryLow ? "warning" : "muted";',
    'hosts.filter((host) => host?.batteryLow)',
    'const { batteryLow } = host;',
    'const row = ({ batteryLow: isLow }: HostEntity) => isLow;',
    "sortBy(hosts, 'batteryLow')",
  ];
  for (const read of reads) assert.deepEqual(hits({ [ENTITY]: batteryLow, [ROW]: read }), []);
});

test('does not take a variable or a key of the same name for a read', () => {
  const namesakes = 'const batteryLow = charge < 20;\nreport({ batteryLow });';
  assert.deepEqual(hits({ [ENTITY]: batteryLow, [ROW]: namesakes }), [`${ENTITY}:2`]);
});

test('leaves alone what its own class, its base class or JSON calls, and the classes a library calls', () => {
  for (const kept of [
    'private charge(): number { return 1; }',
    'protected charge(): number { return 1; }',
    'override validate(): void {}',
    'toJSON(): string { return this.id; }',
    'constructor(readonly charge: number) {}',
  ]) {
    assert.deepEqual(hits({ [ENTITY]: host(kept) }), []);
  }
  const controller = 'apps/api/src/hosts/queries/list-hosts/list-hosts.http.controller.ts';
  assert.deepEqual(hits({ [controller]: host('list(): void {}') }), []);
});
