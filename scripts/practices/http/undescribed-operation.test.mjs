import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './undescribed-operation.mjs';

const COMMAND = 'apps/api/src/admin/commands/ban-user/ban-user.http.controller.ts';
const route = (verb, options, more = '') =>
  `@ApiTags('admin') class BanUserHttpController {
  @${verb}(':id/ban') @ApiResponse({ status: 200 })
  @ApiOperation(${options})
  ${more}
  async ban() {}
}`;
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

test('a route with one of the three decorators missing is a hit, whatever its verb', () => {
  const bare = (own, shared = '') =>
    linesIn(practice, COMMAND, `${shared}\nclass A {\n${own}\nrun() {}\n}`);
  const operation = "@ApiOperation({ summary: 'List users' })";
  assert.deepEqual(bare(`@Get() ${operation} @ApiResponse({ status: 200 })`), [4]);
  assert.deepEqual(bare(`@Get() ${operation}`, "@ApiTags('admin')"), [4]);
  assert.deepEqual(bare(`@Sse() @ApiResponse({ status: 200 })`, "@ApiTags('admin')"), [4]);
  assert.deepEqual(bare('@Get()'), [4, 4, 4]);
  assert.deepEqual(bare('@All()'), [4, 4, 4]);
  assert.deepEqual(bare('@Head()'), [4, 4, 4]);
  assert.deepEqual(bare('@Options()'), [4, 4, 4]);
  assert.deepEqual(bare('@RequestMapping({ method: RequestMethod.GET })'), [4, 4, 4]);
  const problem = '@ApiProblemResponse({ status: 404 })';
  assert.deepEqual(bare(`@Get() ${operation} ${problem}`, "@ApiTags('admin')"), [4]);
  assert.deepEqual(bare(`@Get() ${operation} @ApiOkResponse()`, "@ApiTags('admin')"), []);
});

test('a route left out of the reference needs none, and a method that is no route neither', () => {
  const of = (own, shared = '') =>
    linesIn(practice, COMMAND, `${shared} class A { ${own} run() {} }`);
  assert.deepEqual(of('@Post() @ApiExcludeEndpoint()'), []);
  assert.deepEqual(of('@Get()', '@ApiExcludeController()'), []);
  assert.deepEqual(of('@OnEvent(HostPairedDomainEvent.name)'), []);
});

test('a route that names itself is a hit', () => {
  assert.deepEqual(at('Get', "{ summary: 'List users', operationId: 'listUsers' }"), [3]);
  const elsewhere = 'apps/api/src/admin/decorators/admin-read.decorator.ts';
  const named = "const LIST = { operationId: 'listUsers' };";
  assert.deepEqual(linesIn(practice, COMMAND, `${named}\n${route('Get', 'LIST')}`), [1]);
  for (const given of ['operationId: name', 'operationId'])
    assert.deepEqual(linesIn(practice, elsewhere, `ApiOperation({ ${given} });`), [1], given);
  const policy = 'apps/api/src/admin/domain/operation.policy.ts';
  assert.deepEqual(linesIn(practice, policy, 'const step = { operationId: id };'), []);
});
