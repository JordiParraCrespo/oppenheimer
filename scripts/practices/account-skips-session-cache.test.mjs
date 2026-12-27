import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './account-skips-session-cache.mjs';
import { linesIn } from './support/harness.mjs';

const HANDLER = 'apps/api/src/users/commands/ban-user/ban-user.command-handler.ts';
const at = (body, cache = '') =>
  linesIn(
    practice,
    HANDLER,
    `class C {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepositoryPort, ${cache}) {}
  async execute(command) {
    ${body}
  }
}`,
  );
const CACHE = '@Inject(SESSION_CACHE) private readonly sessionCache: SessionCachePort';

test('an account written with no word to its cached sessions is stale in them', () => {
  assert.deepEqual(at('await this.users.edit(command.userId, (user) => user.ban());'), [4]);
  assert.deepEqual(at('await this.users.delete(user);'), [4]);
});

test('a handler that is given the session cache may write', () => {
  assert.deepEqual(at('await this.users.edit(command.userId, change);', CACHE), []);
});

test('reading an account leaves nothing stale', () => {
  assert.deepEqual(at('return this.users.findOneByEmail(command.email);'), []);
});
