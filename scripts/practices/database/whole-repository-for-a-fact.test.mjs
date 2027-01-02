import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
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

test('a module inside the owner is another module', () => {
  const inside = 'apps/api/src/bots/modules/places/application/turn.resolver.ts';
  const text = READS.replace('../../bots/', '../../../');
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [inside]: text }), [`${inside}:3`]);
});

test('a port with no aggregate behind it reads one thing already', () => {
  assert.deepEqual(hitsIn(practice, { [RESOLVER]: READS }), []);
});

test('what a file only hands on is called in another, and that one says what for', () => {
  const text = holding('return botTools(this.bots);');
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: text }), []);
});

const picking = (names) =>
  holding('return this.bots[method](id);', `Pick<BotRepositoryPort, ${names}>`);

test('narrowed by the module that takes it, it is the same port', () => {
  for (const type of [
    `Pick<BotRepositoryPort, 'findForTurn'>`,
    `Pick<\n    BotRepositoryPort,\n    'findForTurn' | 'findName'\n  >`,
  ]) {
    const text = holding('return this.bots.findForTurn(id);', type);
    assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: text }), [`${RESOLVER}:3`], type);
  }
  const named = `import type { BotRepositoryPort } from '../../bots/database/bot.repository.port';

export type BotNames = Pick<BotRepositoryPort, 'findName'>;`;
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: named }), [`${RESOLVER}:3`]);
});

test('a method picked to write is a write, and the owner may pick from its own', () => {
  const both = { ...ENTITY, [RESOLVER]: READS, [BESIDE_IT]: picking(`'findName' | 'edit'`) };
  assert.deepEqual(hitsIn(practice, both), []);
  const own = 'apps/api/src/bots/application/turn.resolver.ts';
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [own]: picking(`'findName'`) }), []);
});

test('what the owner names and hands out is its own to change', () => {
  const text = `import type { BotNameReader } from '../../bots/database/bot.repository.port';
class C {
  constructor(@Inject(BOT_NAME_READER) private readonly names: BotNameReader) {}
  run(id) { return this.names.findName(id); }
}`;
  assert.deepEqual(hitsIn(practice, { ...ENTITY, [RESOLVER]: text }), []);
});
