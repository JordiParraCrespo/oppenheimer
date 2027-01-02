import assert from 'node:assert/strict';
import test from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './statement-in-a-use-case.mjs';

const HANDLER = 'apps/api/src/chat/commands/end-chat/end-chat.command-handler.ts';
const at = (text, path = HANDLER) => linesIn(practice, path, text);
const inTransaction = (line, manager = 'manager', opened = 'this.outbox.transaction') =>
  `await ${opened}(async (${manager}) => {\n${line}\n});`;

// Regression: `outbox.transaction((manager) => manager.query('UPDATE …'))` in a handler, for two
// writes in one transaction, loaded no TypeORM, and no import rule saw it.
test('what a use case runs on the manager of its transaction, to read or to write', () => {
  for (const statement of [
    `await manager.query('UPDATE chat SET "endedAt" = now() WHERE id = $1', [id]);`,
    `const [chat] = await manager.query('SELECT 1 FROM chat WHERE id = $1', [id]);`,
    `await manager.update('chat', { id }, { endedAt });`,
    `const chat = await manager.getRepository('chat').findOneBy({ id });`,
  ])
    assert.deepEqual(at(inTransaction(statement)), [2], statement);
  for (const opened of ['this.outbox.transaction', 'this.flags.serialized'])
    assert.deepEqual(at(inTransaction(`await tx.delete('chat', { id });`, 'tx', opened)), [2]);
  const own = `class H {\nend(tx: FlagTransaction) {\nreturn tx.delete('chat', { id });\n} }`;
  assert.deepEqual(at(own), [3]);
});

test('SQL, whatever it is run on, also where a constant holds it', () => {
  for (const statement of [
    'SELECT 1 FROM chat',
    'WITH gone AS (…) SELECT 1',
    'INSERT INTO chat …',
    'UPDATE chat SET …',
    'DELETE FROM chat',
    'MERGE INTO chat …',
    'TRUNCATE chat',
    'LOCK TABLE chat',
  ])
    assert.deepEqual(at(`await this.store.query('${statement}');`), [1], statement);
  const sql = 'const LOCK = `\n  LOCK TABLE chat`;';
  assert.deepEqual(at(`${sql}\nawait this.store.query(LOCK);`), [3]);
  assert.deepEqual(at("const { query } = tx;\nawait query('SELECT 1');"), [2]);
});

test('a manager that is passed on to a port, and a query that is no SQL', () => {
  for (const right of [
    'await this.chats.save(chat, manager);',
    'await this.chats.end({ manager, id });',
    'await this.events.stageEvents(manager, chat.events);',
  ])
    assert.deepEqual(at(inTransaction(right)), [], right);
  assert.deepEqual(at("const found = await this.search.query('colour');"), []);
  assert.deepEqual(at('const { id } = message.query;\nawait this.search.query(id);'), []);
});

test('an adapter runs its statements, and a probe asks whether the database answers', () => {
  const text = inTransaction("await manager.query('SELECT 1');");
  for (const path of [
    'chat/database/chat.repository.ts',
    'chat/infrastructure/chat-search.gateway.ts',
    'chat/modules/drafts/database/draft.repository.ts',
    'health/probes/readiness.indicator.ts',
  ])
    assert.deepEqual(at(text, `apps/api/src/${path}`), [], path);
  for (const path of [
    'chat/queries/find-chat/find-chat.query-handler.ts',
    'chat/application/chat.policy.ts',
    'chat/domain/chat.policy.ts',
    'chat/dtos/chat.response.dto.ts',
    'chat/guards/chat.guard.ts',
    'chat/decorators/chat.decorator.ts',
    'chat/interceptors/chat.interceptor.ts',
    'chat/database/chat.mapper.ts',
    'chat/infrastructure/chat-search.mapper.ts',
    'chat/chat.di-tokens.ts',
    'chat/chat.resource.ts',
    'chat/modules/drafts/application/draft.policy.ts',
    'chat/modules/drafts/database/draft.mapper.ts',
  ])
    assert.deepEqual(at(text, `apps/api/src/${path}`), [2], path);
});
