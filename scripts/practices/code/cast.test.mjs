import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './cast.mjs';

const at = (text, path = 'apps/api/src/tasks/database/task.repository.ts') =>
  linesIn(practice, path, text);

test('`any`, `!`, `never`, a double cast and a silenced compiler are hits', () => {
  assert.deepEqual(at('const read = (row: any) => row as any;'), [1, 1]);
  assert.deepEqual(at('const name = users.get(id)!.name;'), [1]);
  assert.deepEqual(at('send(payload as never);'), [1]);
  assert.deepEqual(at('const task = (row as unknown) as TaskEntity;'), [1]);
  for (const silenced of ['@ts-expect-error', '@ts-ignore', '@ts-nocheck']) {
    assert.deepEqual(at(`// ${silenced} the types are wrong\nsend(payload);`), [1], silenced);
  }
});

test('an empty object cast to a type with fields is a hit, one filled below it is not', () => {
  assert.deepEqual(at('const filters = given ?? ({} as TaskFilters);'), [1]);
  assert.deepEqual(at('const counts = rows.reduce(count, {} as Record<Status, number>);'), [1]);
  const filled = `const columns = {} as Record<Status, Task[]>;
for (const status of STATUSES) columns[status] = [];`;
  assert.deepEqual(at(filled), []);
  assert.deepEqual(at('const byId = {} as Record<string, Task>;'), []);
  assert.deepEqual(at('const { scale } = options ?? ({} as Partial<Options>);'), []);
});

test('an organization, a query runner or a setting that may be missing is a hit when cast', () => {
  assert.deepEqual(at('const id = scope.organizationId as string;'), [1]);
  assert.deepEqual(at('query.setQueryRunner(manager.queryRunner as QueryRunner);'), [1]);
  assert.deepEqual(at("const redis = this.configService.get('redis') as RedisConfig;"), [1]);
  assert.deepEqual(at('requireTenant(scope);\nconst id = scope.organizationId;'), []);
});

test('JSON taken for a named shape is a hit, by a cast, an annotation or a return type', () => {
  assert.deepEqual(at('const config = JSON.parse(text) as Config;'), [1]);
  assert.deepEqual(at('const config: Config = JSON.parse(text);'), [1]);
  assert.deepEqual(at('function read(text: string): Config { return JSON.parse(text); }'), [1]);
  assert.deepEqual(at('const { id } = (await response.json()) as { id: string };'), [1]);
  assert.deepEqual(at('const config = JSON.parse(text);'), [1]);
});

test('keeping the JSON as `unknown` for a line does not make the cast after it a proof', () => {
  assert.deepEqual(at('const body: unknown = JSON.parse(text);\nsave(body as Config);'), [2]);
  assert.deepEqual(at('let body: unknown;\nbody = JSON.parse(text);\nsave(body as Config);'), [3]);
});

test('JSON left open, or handed to what checks it, is not', () => {
  const text = `const body: unknown = JSON.parse(text);
const row = body as Record<string, unknown>;
const { message } = JSON.parse(text) as { message?: unknown };
const draft = JSON.parse(text) as Partial<Draft>;
const parsed = schema.parse(await response.json());`;
  assert.deepEqual(at(text), []);
});

test('`as const`, a global added to, a run-time copy key and an explained `any` are not', () => {
  assert.deepEqual(at("const KINDS = ['a', 'b'] as const;"), []);
  assert.deepEqual(at('const store = globalThis as unknown as { store?: Store };'), []);
  assert.deepEqual(at('const title = i18n.t(keyOf(error) as never);'), []);
  const explained = `// biome-ignore lint/suspicious/noExplicitAny: Nest types its factories so
type Factory = (...given: any[]) => Options;`;
  assert.deepEqual(at(explained), []);
});

test('a cast with a reason above it is excused, and one with none is not', () => {
  const named = { ...practice, id: 'cast' };
  const excused = (why) =>
    linesIn(
      named,
      'packages/backend/authz/src/ability/can-access-row.ts',
      `// allow(cast): ${why}
return ability.can(action, row as unknown as string);`,
    );
  assert.deepEqual(excused('CASL types a tagged subject as its name'), []);
  assert.deepEqual(excused('needed'), [2]);
});
