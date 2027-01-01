import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './check-behind-its-catalog.mjs';

const SCHEMA = 'packages/shared/src/schemas/task.schema.ts';
const ENTITY = 'apps/api/src/tasks/database/task.orm-entity.ts';
const UNTOUCHED = {
  'apps/api/package.json': '{ "dependencies": { "@oppenheimer/shared": "workspace:*" } }',
};

const STATUSES = "'todo', 'doing', 'done'";
const BUILT = `\${sqlList(TASK_STATUSES)}`;
const ONE_MORE = "'todo', 'doing', 'blocked', 'done'";

const catalog = (members, name = 'TASK_STATUSES') =>
  `export const ${name} = [${members}] as const;`;
const entity = (members, column = 'status') =>
  `@Check('CHK_task_${column}', \`"${column}" IN (${members})\`)\nexport class TaskOrmEntity {}`;

/** What is hit where a branch turns the files `before` into `now`. */
const hits = (before, now) =>
  hitsIn(practice, { ...UNTOUCHED, ...before, ...now }, { ...UNTOUCHED, ...before });

test('a value added to a catalog is a hit where a CHECK still types the ones from before', () => {
  const before = { [SCHEMA]: catalog(STATUSES), [ENTITY]: entity(STATUSES) };
  assert.deepEqual(hits(before, { [SCHEMA]: catalog(ONE_MORE) }), [`${SCHEMA}:1`]);
  // A value under a new name is one that the column refuses too.
  assert.deepEqual(hits(before, { [SCHEMA]: catalog("'todo', 'active', 'done'") }), [
    `${SCHEMA}:1`,
  ]);
  const edited = entity(STATUSES).replace('CHK_task_status', 'CHK_task_state');
  assert.deepEqual(hits(before, { [SCHEMA]: catalog(ONE_MORE), [ENTITY]: edited }), [
    `${SCHEMA}:1`,
  ]);
});

test('a CHECK that has the new value, typed or from the catalog, is right', () => {
  const before = { [SCHEMA]: catalog(STATUSES), [ENTITY]: entity(STATUSES) };
  const now = { [SCHEMA]: catalog(ONE_MORE) };
  assert.deepEqual(hits(before, { ...now, [ENTITY]: entity(ONE_MORE) }), []);
  assert.deepEqual(hits(before, { ...now, [ENTITY]: entity(BUILT) }), []);
  assert.deepEqual(hits({ ...before, [ENTITY]: entity(BUILT) }, now), []);
});

test('nothing is behind a catalog that is new, gone, shorter or as it was', () => {
  const before = { [SCHEMA]: catalog(STATUSES), [ENTITY]: entity(STATUSES) };
  assert.deepEqual(hits(before, {}), []);
  assert.deepEqual(hits(before, { [SCHEMA]: `${catalog(STATUSES)}\nexport const A = 1;` }), []);
  assert.deepEqual(hits(before, { [SCHEMA]: catalog("'todo', 'done'") }), []);
  assert.deepEqual(hits({ [ENTITY]: entity(STATUSES) }, { [SCHEMA]: catalog(ONE_MORE) }), []);
  assert.deepEqual(hits(before, { [SCHEMA]: catalog(ONE_MORE, 'TASK_STATES') }), []);
  // One of the same name in another module is a set of its own.
  const slack = 'apps/api/src/slack/domain/slack-task.policy.ts';
  assert.deepEqual(hits(before, { [slack]: catalog(ONE_MORE) }), []);
});

test('a CHECK that was no copy before the branch stays a set of its own', () => {
  const grown = { [SCHEMA]: catalog(ONE_MORE) };
  const part = { [SCHEMA]: catalog(STATUSES), [ENTITY]: entity("'todo', 'doing'") };
  assert.deepEqual(hits(part, grown), []);
});

test('of two catalogs with equal members, a CHECK is behind the one that its column is named after', () => {
  const share = 'apps/api/src/sessions/database/share.orm-entity.ts';
  const levels = catalog("'read', 'write'", 'SCOPE_LEVELS');
  const access = catalog("'read', 'write'", 'SHARE_ACCESS');
  const before = { [SCHEMA]: `${levels}\n${access}`, [share]: entity("'read', 'write'", 'access') };
  const grown = (list) => list.replace("'write'", "'write', 'admin'");
  assert.deepEqual(hits(before, { [SCHEMA]: `${levels}\n${grown(access)}` }), [`${SCHEMA}:2`]);
  assert.deepEqual(hits(before, { [SCHEMA]: `${grown(levels)}\n${access}` }), []);
});

test('a CHECK with a whole catalog and a value beside it is behind that catalog', () => {
  const providers = "'claude', 'codex', 'grok', 'pi'";
  const before = {
    [SCHEMA]: catalog(providers, 'BOT_PROVIDERS'),
    [ENTITY]: entity(`${providers}, 'off'`, 'provider'),
  };
  const grown = { [SCHEMA]: catalog(`${providers}, 'muse'`, 'BOT_PROVIDERS') };
  assert.deepEqual(hits(before, grown), [`${SCHEMA}:1`]);
  const typed = entity(`${providers}, 'muse', 'off'`, 'provider');
  assert.deepEqual(hits(before, { ...grown, [ENTITY]: typed }), []);
  // The value that the CHECK had beside the catalog's is not refused.
  const off = { [SCHEMA]: catalog(`${providers}, 'off'`, 'BOT_PROVIDERS') };
  assert.deepEqual(hits(before, off), []);
});

test('a catalog grows with the one that it spreads', () => {
  const stages = 'packages/shared/src/schemas/stage.schema.ts';
  const before = {
    [stages]: catalog("'todo', 'doing'", 'WORK_STAGES'),
    [SCHEMA]: catalog("...WORK_STAGES, 'done'"),
    [ENTITY]: entity(STATUSES),
  };
  const now = { [stages]: catalog("'todo', 'doing', 'blocked'", 'WORK_STAGES') };
  assert.deepEqual(hits(before, now), [`${SCHEMA}:1`]);
});
