import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './breaking-migration.mjs';

const PATH = 'apps/api/src/tasks/database/migrations/1800000000000-AddTaskEstimate.ts';

/** The lines hit in a migration whose `up()` runs these, the first on line 2, beside the rest of its file. */
function migrating(statements, { rest = '', before = {} } = {}) {
  const calls = statements.map((sql) =>
    sql.startsWith('//') ? sql : `await runner.query(\`${sql}\`);`,
  );
  const text = `class AddTaskEstimate { async up(runner) {\n${calls.join('\n')}\n}\n${rest} }`;
  const hits = hitsIn({ ...practice, id: 'breaking-migration' }, { [PATH]: text }, before);
  return hits.map((hit) => Number(hit.split(':').at(-1)));
}

test('what the release before reads or relies on, taken away, is a hit', () => {
  const statements = [
    'DROP TABLE "goal"',
    'ALTER TABLE "task" DROP COLUMN "goalId"',
    'ALTER TABLE "goal" RENAME TO "milestone"',
    'ALTER TABLE "task" RENAME COLUMN "goalId" TO "milestoneId"',
    'ALTER TABLE "task" ALTER COLUMN "rank" TYPE integer USING "rank"::integer',
    'ALTER TABLE "task" ALTER COLUMN "rank" SET DATA TYPE integer',
    'ALTER TABLE "task" ALTER COLUMN "rank" DROP DEFAULT',
    'ALTER TABLE "task" DROP CONSTRAINT "UQ_task_project_number"',
    'ALTER TABLE "task_tag" DROP CONSTRAINT "PK_task_tag"',
    'DROP INDEX IF EXISTS "UQ_task_slug"',
    `DELETE FROM "task" WHERE status = 'later'`,
    'TRUNCATE "task_tag"',
    `UPDATE "task" SET status = 'todo' WHERE status = 'later'`,
    `UPDATE "task" t SET status = 'todo' FROM "goal" g WHERE g.id = t."goalId"`,
    `UPDATE "task" AS t SET status = 'todo'`,
  ];
  assert.deepEqual(
    migrating(statements),
    statements.map((_, i) => i + 2),
  );
});

test('what only adds or allows more is not a hit, nor is a constraint or an index under a new name', () => {
  const statements = [
    'CREATE TABLE "estimate" ("taskId" uuid NOT NULL)',
    'ALTER TABLE "task" ADD COLUMN "estimate" integer',
    'ALTER TABLE "task" ALTER COLUMN "goalId" DROP NOT NULL',
    'ALTER TABLE "task" ADD CONSTRAINT "CHK_task_closed" CHECK ("closedAt" IS NOT NULL OR open)',
    'ALTER TABLE "task" RENAME CONSTRAINT "PK_goal" TO "PK_milestone"',
    'ALTER INDEX "IDX_goal" RENAME TO "IDX_milestone"',
    'ALTER TABLE "task" DROP CONSTRAINT IF EXISTS "CHK_task_closed"',
    'DROP INDEX "IDX_task_rank"',
  ];
  assert.deepEqual(migrating(statements), []);
});

test('a column that may not be empty needs a value for the release that does not write it', () => {
  const add = 'ALTER TABLE "task" ADD COLUMN "estimate" numeric(5, 2)';
  const require = 'ALTER TABLE "task" ALTER COLUMN "estimate" SET NOT NULL';
  assert.deepEqual(migrating([`${add} NOT NULL`]), [2]);
  assert.deepEqual(migrating([add, require]), [3]);
  assert.deepEqual(migrating([`${add} NOT NULL DEFAULT 0`]), []);
  assert.deepEqual(migrating([`${add} DEFAULT 0`, require]), []);
});

test('filling a column the migration adds, or working on a table it made, changes nothing stored', () => {
  const add = 'ALTER TABLE "task" ADD "estimate" integer';
  const backfill = 'UPDATE "task" SET "estimate" = 1 WHERE "estimate" IS NULL';
  assert.deepEqual(migrating([add, backfill]), []);
  assert.deepEqual(migrating([backfill]), [2]);
  const another = 'UPDATE "task" SET "estimate" = (SELECT max("size") FROM "step"), "rank" = 0';
  assert.deepEqual(migrating([add, another]), [3]);
  const temporary = [
    'CREATE TEMPORARY TABLE "moved" AS SELECT 1',
    'UPDATE "moved" SET "rank" = 1',
    'DELETE FROM "moved"',
    'TRUNCATE "moved"',
    'DROP TABLE IF EXISTS "moved"',
  ];
  assert.deepEqual(migrating(temporary), []);
  assert.deepEqual(migrating(['DROP TABLE "moved"', 'CREATE TABLE "moved" (id uuid)']), [2]);
});

test('giving the owner a new module’s permissions is not a rewrite', () => {
  const grant = `UPDATE "role" SET "permissions" = "permissions" || '[]' WHERE "slug" = 'owner'`;
  assert.deepEqual(migrating([grant, 'UPDATE "role_catalog_version" SET "version" = 2']), []);
});

test('a statement kept in a helper or a list is read, and `down()` is not', () => {
  const drop = '`DROP TABLE "goal"`';
  assert.deepEqual(
    migrating([], { rest: `async move(runner) { await runner.query(${drop}); }` }),
    [4],
  );
  assert.deepEqual(
    migrating([], { rest: `async down(runner) { await runner.query(${drop}); }` }),
    [],
  );
  assert.deepEqual(migrating([], { rest: `steps = [{ up: 'SELECT 1', down: ${drop} }];` }), []);
});

test('a migration that was there before the branch is history, and a reason excuses a statement', () => {
  const drop = 'ALTER TABLE "task" DROP COLUMN "goalId"';
  assert.deepEqual(migrating([drop], { before: { [PATH]: 'class AddTaskEstimate {}' } }), []);
  const why = '// allow(breaking-migration): nothing has read it since the release before last';
  assert.deepEqual(migrating([why, drop]), []);
});
