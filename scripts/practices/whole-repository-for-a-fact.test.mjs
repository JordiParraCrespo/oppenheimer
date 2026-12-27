import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from './support/harness.mjs';
import practice from './whole-repository-for-a-fact.mjs';

const ENTITY = { 'apps/api/src/bots/domain/bot.entity.ts': 'export class BotEntity {}' };
const RESOLVER = 'apps/api/src/chat/application/turn.resolver.ts';
const BESIDE_IT = 'apps/api/src/chat/application/rename.resolver.ts';

const holding = (body, type = 'BotRepositoryPort') =>
  `import type { BotRepositoryPort } from '../../bots/database/bot.repository.port';
class C {
  constructor(private readonly bots: ${type}) {}
  run(bots) { ${body} }
}`;
const READS = holding('bots.map(name); return this.bots.findForTurn(id);');
const WRITES = holding('return this.bots.edit(id, rename);');

test('another module’s repository, held to read one thing, is more than it needs', () => {
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: READS }), [`${RESOLVER}:3`]);
});

test('a module that writes the row takes the whole port, in every file of it', () => {
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: READS, [BESIDE_IT]: WRITES }), []);
});

test('the owner’s own files take it', () => {
  const own = 'apps/api/src/bots/application/turn.resolver.ts';
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [own]: READS }), []);
});

test('a port with no aggregate behind it, or narrowed to its one method, reads one thing already', () => {
  assert.deepEqual(hitsIn(practice, { [RESOLVER]: READS }), []);
  const picked = holding(
    'return this.bots.findForTurn(id);',
    `Pick<BotRepositoryPort, 'findForTurn'>`,
  );
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: picked }), []);
});
