import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './account-skips-session-cache.mjs';

const HANDLER = 'apps/api/src/users/commands/ban-user/ban-user.command-handler.ts';
const at = (body, cache = '', port = 'UserRepositoryPort') =>
  linesIn(
    practice,
    HANDLER,
    `class C {
  constructor(@Inject(USER_REPOSITORY) private readonly users: ${port}, ${cache}) {}
  async execute(command) {
    ${body}
  }
}`,
  );
const CACHE = '@Inject(SESSION_CACHE) private readonly sessionCache: SessionCachePort';

test('an account written with no word to its cached sessions is stale in them', () => {
  assert.deepEqual(at('await this.users.edit(command.userId, (user) => user.ban());'), [4]);
  assert.deepEqual(at('await this.users.delete(user);'), [4]);
  const narrowed = "Pick<UserRepositoryPort, 'edit'>";
  assert.deepEqual(at('await this.users.edit(command.userId, ban);', '', narrowed), [4]);
});

test('a handler that is given the session cache may write', () => {
  assert.deepEqual(at('await this.users.edit(command.userId, change);', CACHE), []);
});

test('reading an account leaves nothing stale', () => {
  assert.deepEqual(at('return this.users.findOneByEmail(command.email);'), []);
});

const statements = (path, ...lines) =>
  linesIn({ ...practice, id: 'cached' }, path, lines.join('\n'));
const BANS = 'apps/api/src/users/database/user-ban.repository.ts';
const SESSIONS = 'apps/api/src/auth/database/session-organization.repository.ts';
const WRITE = `await manager.query('UPDATE "user" SET banned = true WHERE id = $1', [id]);`;

test('a row that a session copies is written through the port, where its callers are seen', () => {
  const written = [
    WRITE,
    'await manager.update(UserOrmEntity, { id }, { banned: true });',
    'await manager.createQueryBuilder().update(UserOrmEntity).set({ banned }).execute();',
  ];
  assert.deepEqual(statements(BANS, ...written), [1, 2, 3]);
  const ended = [
    'await manager.update(Session, { id }, given);',
    `await manager.query('DELETE FROM session');`,
  ];
  assert.deepEqual(statements(SESSIONS, ...ended), [1, 2]);
});

test('the port’s own repository writes, a second one reads or keeps other rows', () => {
  assert.deepEqual(statements('apps/api/src/users/database/user.repository.ts', WRITE), []);
  const others = [
    `await manager.query('SELECT id FROM "user" WHERE banned');`,
    `await manager.query('UPDATE user_role SET "roleId" = $1', [roleId]);`,
  ];
  assert.deepEqual(statements(BANS, ...others), []);
});

test('a write from another module is refused as a foreign one, and not twice', () => {
  assert.deepEqual(statements('apps/api/src/profile/database/name.repository.ts', WRITE), []);
});

test('the comment above says why no cached session goes stale', () => {
  const why = '// allow(cached): these sessions have run out, and their copies with them';
  assert.deepEqual(statements(SESSIONS, why, `await manager.query('DELETE FROM session');`), []);
});
