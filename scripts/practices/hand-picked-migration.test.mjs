import assert from 'node:assert/strict';
import { test } from 'node:test';
import practice from './hand-picked-migration.mjs';
import { hitsIn } from './support/harness.mjs';

const TABLES = {
  'apps/api/src/hosts/database/host.orm-entity.ts': "@Entity('host') class HostOrmEntity {}",
  'apps/api/src/tasks/database/task.orm-entity.ts': "@Entity('task') class TaskOrmEntity {}",
  'apps/api/src/roles/database/role.orm-entity.ts': "@Entity('role') class RoleOrmEntity {}",
};

/** The hits in a migration of `folder` that runs these, its class on line 1. */
function adding(statements, { folder = 'hosts/', at = '1798179403973', before = {} } = {}) {
  const path = `apps/api/src/${folder}database/migrations/${at}-AddHostHold.ts`;
  const calls = statements.map((sql) => `await runner.query(\`${sql}\`);`).join('\n');
  const text = `class AddHostHold { async up(runner) { ${calls} }
async down(runner) { await runner.query('ALTER TABLE "task" DROP COLUMN "heldAt"'); } }`;
  return hitsIn(practice, { ...TABLES, [path]: text }, before).length;
}

const HOST = 'ALTER TABLE "host" ADD COLUMN "heldAt" timestamptz';
const TASK = 'CREATE INDEX "IDX_task_held"\n        ON "task" ("heldAt")';

test('a timestamp nobody’s clock wrote is a hit', () => {
  const typed = ['1798100000000', '1798191000000', '1798179403000', '1795950000002'];
  for (const at of typed) assert.equal(adding([HOST], { at }), 1, at);
  const written = ['1798179403973', '1798179403900', '1798179403001', '1798179400012'];
  for (const at of written) assert.equal(adding([HOST], { at }), 0, at);
});

test('a shared migration that changes the tables of one module is a hit', () => {
  const shared = { folder: '' };
  assert.equal(adding([HOST], shared), 1);
  assert.equal(adding(['CREATE TABLE "host" (id uuid)'], shared), 1);
  assert.equal(adding([HOST, TASK], shared), 0);
  assert.equal(adding(['SELECT set_updated_at()'], shared), 0);
});

test('a table no module declares, as the outbox’s, belongs to the shared folder', () => {
  const outbox = 'ALTER TABLE "outbox_message" ADD "reason" text';
  assert.equal(adding([outbox], { folder: '' }), 0);
  assert.equal(adding([HOST, outbox], { folder: '' }), 0);
});

test('a module’s migration that changes a table of another is a hit, however it changes it', () => {
  const others = [
    TASK,
    'CREATE UNIQUE INDEX IF NOT EXISTS "UQ_task" ON task (id)',
    'ALTER TABLE IF EXISTS ONLY "task" ADD "heldAt" timestamptz',
    'DROP TABLE IF EXISTS "task"',
    `UPDATE "task" SET "heldAt" = now()`,
    `ALTER TABLE "task" ADD "heldAt" \${TYPE}`,
  ];
  for (const other of others) assert.equal(adding([HOST, other]), 1, other);
  assert.equal(adding(['CREATE TABLE "host_moved" (id uuid)', TASK]), 1);
});

test('what it reads or points at is not changed, nor is the owner’s role or a table nobody declares', () => {
  const statements = [
    HOST,
    'ALTER TABLE "host" ADD CONSTRAINT "FK_host_task" FOREIGN KEY ("taskId") REFERENCES "task"',
    'INSERT INTO "host" ("id") SELECT "hostId" FROM "task"',
    'UPDATE "role" SET rules = rules || $1',
    'CREATE TABLE "host_moved" (id uuid)',
  ];
  assert.equal(adding(statements), 0);
});

test('a migration that is on main already is history', () => {
  const path = 'apps/api/src/database/migrations/1798100000000-AddHostHold.ts';
  const before = { [path]: 'class AddHostHold {}' };
  assert.equal(adding([HOST], { folder: '', at: '1798100000000', before }), 0);
});
