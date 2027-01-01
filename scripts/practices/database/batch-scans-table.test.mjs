import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './batch-scans-table.mjs';

const REPOSITORY = 'apps/api/src/hosts/database/host-metadata.repository.ts';

/** The hits when a repository runs each of these, one a line. */
const running = (statements) => {
  const calls = statements.map((sql) => `await manager.query(\`${sql}\`, [cutoff, batch]);`);
  return linesIn(practice, REPOSITORY, calls.join('\n'));
};

const OLD = 'SELECT "id" FROM "host_event" WHERE "occurredAt" < $1';

test('a batch that is deleted or changed by a list of ids is a hit, however its size is given', () => {
  const statements = [
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT $2)`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT 5000)`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT 5_000)`,
    `DELETE FROM "host_event" WHERE "id" IN ( ${OLD} LIMIT \${BATCH})`,
    `UPDATE "host_event" SET "kind" = 'seen' WHERE "id" IN (${OLD} LIMIT 5000)`,
    `delete from host_event where id in (select id from host_event limit $1)`,
    `DELETE FROM "host_note" WHERE "eventId" IN (${OLD} LIMIT $2)`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} AND NOT EXISTS (SELECT 1 FROM "host_note") LIMIT $2)`,
  ];
  assert.deepEqual(running(statements), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('so is one that gets a name first', () => {
  const statements = [
    `WITH old AS (${OLD} LIMIT $2) DELETE FROM "host_event" WHERE "id" IN (SELECT "id" FROM old)`,
    `WITH "old" AS MATERIALIZED (${OLD} LIMIT $2)
     DELETE FROM "host_event" WHERE "id" IN (SELECT o."id" FROM "old" o)`,
  ];
  assert.deepEqual(running(statements), [1, 2]);
});

test('so is the condition that a query builder is handed', () => {
  const where = `.where('id IN (SELECT id FROM host_event LIMIT :batch)', { batch })`;
  const builder = (does) => `await events.createQueryBuilder()${does}${where}.execute();`;
  assert.deepEqual(linesIn(practice, REPOSITORY, builder('.delete()')), [1]);
  assert.deepEqual(linesIn(practice, REPOSITORY, builder('.update({ seen: true })')), [1]);
  assert.deepEqual(linesIn(practice, REPOSITORY, builder('.select()')), []);
});

test('a batch that is picked by its place in the table is not, nor one by an array of its keys', () => {
  const statements = [
    `DELETE FROM "host_event" WHERE ctid = ANY (ARRAY(SELECT ctid FROM "host_event" LIMIT $2))`,
    `DELETE FROM "host_note" WHERE "eventId" = ANY (ARRAY(${OLD} LIMIT $2))`,
  ];
  assert.deepEqual(running(statements), []);
});

test('a list with no size, or with a small one, is no batch, nor is what a claim locks', () => {
  const statements = [
    `DELETE FROM "host_event" WHERE "id" IN (${OLD})`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT 1)`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT 200)`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT greatest((SELECT 5000) - $2, 0))`,
    `UPDATE "host_event" SET "kind" = 'seen' WHERE "id" IN (${OLD} LIMIT $2 FOR UPDATE SKIP LOCKED)`,
    `UPDATE "host_event" SET "kind" = 'seen' WHERE "id" IN (${OLD} LIMIT $2 FOR NO KEY UPDATE)`,
  ];
  assert.deepEqual(running(statements), []);
});

test('a limit in another query of the statement gives the list no size', () => {
  const statements = [
    `DELETE FROM "host_event" WHERE "id" IN (${OLD} AND "seq" < (SELECT "seq" FROM "host" LIMIT $2))`,
    `DELETE FROM "host_event" WHERE "id" IN (${OLD}) AND "seq" < (SELECT "seq" FROM "host" LIMIT $2)`,
  ];
  assert.deepEqual(running(statements), []);
});

test('what is read, what is kept, and a batch that is joined for its values are not', () => {
  const statements = [
    `SELECT * FROM "host_event" WHERE "id" IN (${OLD} LIMIT $2)`,
    `DELETE FROM "host_event" WHERE "hostId" = $1 AND "id" NOT IN (${OLD} LIMIT $2)`,
    `WITH old AS (${OLD} LIMIT $2) UPDATE "host_event" e SET "kind" = old.kind FROM old WHERE e.id = old.id`,
    `WITH old AS (${OLD} LIMIT $2) DELETE FROM "host_event" WHERE "id" IN (SELECT "id" FROM older)`,
  ];
  assert.deepEqual(running(statements), []);
});

test('a query with a name in a class that deletes elsewhere is a read as well', () => {
  const page = `page = 'SELECT * FROM "host_event" WHERE "id" IN (${OLD} LIMIT $2)';`;
  const text = `class HostMetadata { ${page} forget() { return this.events.delete({}); } }`;
  assert.deepEqual(linesIn(practice, REPOSITORY, text), []);
});

test('a package and a migration are read, a spec and what is no backend are not', () => {
  const text = `await runner.query('DELETE FROM "host_event" WHERE "id" IN (${OLD} LIMIT 5000)');`;
  const at = (path) => linesIn(practice, path, text).length;
  assert.equal(at('packages/backend/ddd/src/outbox/outbox-delivery.repository.ts'), 1);
  assert.equal(at('apps/api/src/hosts/database/migrations/1798179403973-DropOldEvents.ts'), 1);
  assert.equal(at('apps/api/src/hosts/__tests__/host-metadata.integration.spec.ts'), 0);
  assert.equal(at('scripts/stack/seed.mjs'), 0);
});
