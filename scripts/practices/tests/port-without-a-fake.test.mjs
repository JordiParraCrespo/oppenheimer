import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './port-without-a-fake.mjs';

const PORT = 'apps/api/src/users/application/user-lookup.port.ts';
const SUPPORT = 'apps/api/src/users/__tests__/users-ports.spec-support.ts';

const port = `
export interface UserLookupPort {
  findOneById(id: string): Promise<UserEntity | null>;
}`;

const fakeMadeWith = (made) => `export function userLookupFake() {\n  const fake = ${made};\n}`;

test('a port is a hit until a support file makes its fake', () => {
  assert.deepEqual(hitsIn(practice, { [PORT]: port }), [`${PORT}:2`]);
  const faked = fakeMadeWith("fakeOf<UserLookupPort>('UserLookupPort')");
  assert.deepEqual(hitsIn(practice, { [PORT]: port, [SUPPORT]: faked }), []);
});

test('the fake of the class behind a port stands for the port', () => {
  const faked = fakeMadeWith("fakeOf<UserLookup>('UserLookup')");
  assert.deepEqual(hitsIn(practice, { [PORT]: port, [SUPPORT]: faked }), []);
});

test('a fake a spec keeps to itself, or writes by hand, is none', () => {
  const spec = fakeMadeWith("fakeOf<UserLookupPort>('UserLookupPort')");
  const byHand = fakeMadeWith('{ findOneById: vi.fn() } satisfies UserLookupPort');
  const files = {
    [PORT]: port,
    [SUPPORT]: byHand,
    'apps/api/src/users/__tests__/user-lookup.spec.ts': spec,
  };
  assert.deepEqual(hitsIn(practice, files), [`${PORT}:2`]);
});

test('the other types of a port file are not ports', () => {
  const text = `
export type SessionPort = PortListingMessage['ports'][number];
export interface SessionPortsOutcome { kind: 'listed' }`;
  assert.deepEqual(hitsIn(practice, { [PORT]: text }), []);
});
