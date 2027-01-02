import assert from 'node:assert/strict';
import test from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './foreign-table-write.mjs';

const TABLES = {
  'apps/api/src/bots/database/bot.orm-entity.ts': `@Entity('bot')\nexport class BotOrmEntity {}`,
  'apps/api/src/chat/database/line.orm-entity.ts': `@Entity('line')\nexport class LineOrmEntity {}`,
  'apps/api/src/auth/database/session.orm-entity.ts': `@Entity('session')\nexport class Session {}`,
  'apps/api/src/chat/modules/drafts/database/draft.orm-entity.ts':
    "@Entity('draft') class Draft {}",
  // No entity: the name alone says nothing of who owns the table.
  'apps/api/src/chat/domain/session.ts': 'export class Session {}',
};
const CHAT = 'apps/api/src/chat/database/line.repository.ts';

/** The lines hit in a file of the chat module, beside the tables of four modules. */
const linesOf = (text, { path = CHAT, id } = {}) =>
  hitsIn({ ...practice, id }, { ...TABLES, [path]: text }).map((hit) => Number(hit.split(':')[1]));

test('SQL that writes the table of another module', () => {
  const text = [
    'await manager.query(`INSERT INTO bot (id) VALUES ($1)`, [id]);',
    `await manager.query('UPDATE "bot" SET "lastMessageAt" = now() WHERE id = $1', [id]);`,
    'await this.dataSource.query(`WITH gone AS (DELETE FROM bot b WHERE b.id = $1) SELECT 1`, [id]);',
    'await manager.query(TOUCH, [id]);',
    'const TOUCH = `UPDATE bot AS b SET name = $1`;',
    'await manager.query(`MERGE INTO bot b USING line ON line."botId" = b.id WHEN MATCHED THEN DELETE`);',
    `await manager.query('TRUNCATE bot');`,
    `await manager.query('TRUNCATE TABLE "bot"');`,
  ].join('\n');
  assert.deepEqual(linesOf(text), [1, 2, 3, 4, 6, 7, 8]);
});

test('TypeORM that writes the entity of another module, by whichever way it is reached', () => {
  const text = [
    'class LineRepository {',
    '  constructor(private readonly bots: Repository<BotOrmEntity>) {}',
    '  async touch(manager, id) {',
    '    await manager.update(Session, { id }, { at });',
    '    await manager.getRepository(BotOrmEntity).save(bot);',
    '    await manager.createQueryBuilder().insert().into(BotOrmEntity).values(rows).execute();',
    `    await this.bots.createQueryBuilder('bot').update().set({ at }).where({ id }).execute();`,
    '    await this.bots.delete({ id });',
    '    const repository = manager.getRepository(BotOrmEntity);',
    '    await repository.increment({ id }, "turns", 1);',
    '  }',
    '}',
  ].join('\n');
  assert.deepEqual(linesOf(text), [4, 5, 6, 7, 8, 10]);
  for (const method of ['upsert', 'remove', 'softDelete', 'softRemove', 'restore', 'decrement']) {
    assert.deepEqual(linesOf(`await manager.${method}(BotOrmEntity, given);`), [1], method);
  }
});

// Regression: only the class of an entity was known, and TypeORM takes a table's name as well.
test('TypeORM that writes the table of another module by its name', () => {
  for (const write of [
    `manager.createQueryBuilder().update('bot').set({ at }).where({ id }).execute()`,
    `manager.createQueryBuilder().insert().into('bot').values(rows).execute()`,
    `this.dataSource.createQueryBuilder().delete().from('bot').where({ id }).execute()`,
    `manager.delete('bot', { id })`,
    `this.outbox.transaction(async (tx) => tx.delete('bot', { id }))`,
    `this.rows.manager.update('bot', { id }, { at })`,
    `this.dataSource.getRepository('bot').softDelete({ id })`,
  ])
    assert.deepEqual(linesOf(`await ${write};`), [1], write);
  for (const own of [
    `manager.createQueryBuilder().update('line').set({ at }).execute()`,
    `manager.delete('line', { id })`,
    `this.live.delete('bot')`,
    `url.searchParams.delete('session')`,
  ])
    assert.deepEqual(linesOf(`await ${own};`), [], own);
});

test('its own tables, and a read of another’s, are the module’s to run', () => {
  const text = [
    'await manager.query(`INSERT INTO line (id) SELECT id FROM bot ON CONFLICT DO UPDATE SET n = 1`);',
    'await manager.query(`SELECT 1 FROM line JOIN bot ON bot.id = line."botId" FOR UPDATE OF bot`);',
    'await manager.query(`MERGE INTO line USING bot ON bot.id = line."botId" WHEN MATCHED THEN DELETE`);',
    'await manager.delete(LineOrmEntity, { id });',
    'await manager.findOne(BotOrmEntity, { where: { id } });',
  ].join('\n');
  assert.deepEqual(linesOf(text), []);
});

test('a module inside another writes its own tables, and neither writes those of the other', () => {
  const text = `await manager.query('DELETE FROM draft');\nawait manager.query('DELETE FROM line');`;
  const inside = 'apps/api/src/chat/modules/drafts/database/draft.repository.ts';
  assert.deepEqual(linesOf(text, { path: inside }), [2]);
  assert.deepEqual(linesOf(text), [1]);
});

test('a port, a map or a hash is no table', () => {
  const text = [
    'await this.bots.update(bot);',
    'await this.bots.restore(bot);',
    'this.live.delete(id);',
    `createHash('sha256').update(text).digest('hex');`,
  ].join('\n');
  assert.deepEqual(linesOf(text), []);
});

test('a module that owns no table writes none, and the seed fills those of every module', () => {
  const text = 'await manager.delete(BotOrmEntity, { id });';
  assert.deepEqual(linesOf(text, { path: 'apps/api/src/admin/database/a.repository.ts' }), [1]);
  assert.deepEqual(linesOf(text, { path: 'apps/api/src/database/seed.ts' }), []);
});

test('the comment above says why the owner cannot be asked', () => {
  const text = [
    '// allow(foreign-table-write): Better Auth has no port that could join this transaction',
    'await manager.update(Session, { id }, { at });',
  ].join('\n');
  assert.deepEqual(linesOf(text, { id: 'foreign-table-write' }), []);
});
