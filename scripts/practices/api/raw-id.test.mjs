import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice, { TYPES } from './raw-id.mjs';

const PORT = 'apps/api/src/bots/application/bot-lookup.port.ts';
const at = (text, path = PORT) => linesIn(practice, path, text);

test('an id of ours that is declared a string is a hit wherever a value is declared', () => {
  assert.deepEqual(at('interface A { readonly botId: string }'), [1]);
  assert.deepEqual(at('class A { homeHostId!: string | null }'), [1]);
  assert.deepEqual(at('const find = (userId: string, organizationId: UserId) => userId;'), [1]);
  assert.deepEqual(at('class A { get projectId(): string { return this.props.projectId } }'), [1]);
  assert.deepEqual(at('interface A { ids: X; sessionIds?: readonly string[] }'), [1]);
  assert.deepEqual(at('interface A { hostIds: ReadonlySet<string>;\n taskId: string }'), [1, 2]);
});

test('an id with its type, an id of another kind and an id of another system are left alone', () => {
  assert.deepEqual(at('interface A { botId: BotId | null; hostIds: readonly HostId[] }'), []);
  assert.deepEqual(at('interface A { turnId: string; robotId: string }'), []);
  assert.deepEqual(at('interface A { slackUserId: string; cloudSessionId: string }'), []);
});

// Regression: a kind of id that ids.ts gained was asked of nobody.
test('every id that has a type is asked for', () => {
  const ids = readFileSync(
    new URL('../../../packages/shared/src/schemas/ids.ts', import.meta.url),
    'utf8',
  );
  const declared = [...ids.matchAll(/^export type (\w+) =/gm)].map(([, name]) => name);
  assert.deepEqual([...TYPES.values()].sort(), declared.sort());
});

test('a session is a sign-in in the modules of accounts', () => {
  const text = 'interface A { sessionId: string }';
  assert.deepEqual(at(text, 'apps/api/src/auth/application/session-cache.port.ts'), []);
  assert.deepEqual(at(text, 'apps/api/src/sessions/domain/a.types.ts'), [1]);
});
