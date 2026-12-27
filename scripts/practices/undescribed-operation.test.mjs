import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from './support/harness.mjs';
import practice from './undescribed-operation.mjs';

const COMMAND = 'apps/api/src/admin/commands/ban-user/ban-user.http.controller.ts';
const route = (verb, options, more = '') =>
  `class BanUserHttpController {\n  @${verb}(':id/ban')\n  @ApiOperation(${options})\n  ${more}\n  async ban() {}\n}`;
const at = (...parts) => linesIn(practice, COMMAND, route(...parts));

test('a route that changes something and does not say what it refuses is a hit', () => {
  assert.deepEqual(at('Post', "{ summary: 'Ban a user' }"), [3]);
  assert.deepEqual(at('Delete', "{ summary: 'Ban a user', tags: ['admin'] }"), [3]);
});

test('a description that only says the summary again is a hit', () => {
  const again = "{ summary: 'Ban a user', description: 'This route bans the user.' }";
  assert.deepEqual(at('Post', again), [3]);
  const more = "{ summary: 'Ban a user', description: 'You cannot ban yourself.' }";
  assert.deepEqual(at('Post', more), []);
  assert.deepEqual(at('Post', "{ summary: 'Ban a user', description: BAN_REFUSALS }"), []);
});

test('a refusal said in the summary or in a problem response is enough', () => {
  assert.deepEqual(at('Post', "{ summary: 'Ban a user, refused for yourself' }"), []);
  const problem = "@ApiProblemResponse({ status: 404, code: 'ADMIN_009' })";
  assert.deepEqual(at('Post', "{ summary: 'Ban a user' }", problem), []);
});

test('a route that only reads is left alone, a POST among the queries too', () => {
  assert.deepEqual(at('Get', "{ summary: 'List users' }"), []);
  const query = 'apps/api/src/organizations/queries/check-slug/check-slug.http.controller.ts';
  assert.deepEqual(linesIn(practice, query, route('Post', "{ summary: 'Check a slug' }")), []);
});
