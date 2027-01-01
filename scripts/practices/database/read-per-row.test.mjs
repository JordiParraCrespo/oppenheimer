import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './read-per-row.mjs';

const PATH = 'apps/api/src/notes/application/note.resolver.ts';

/** The lines hit in a method's `body`, counted from the first after its opening one. */
function at(body, checked = practice) {
  const text = `class NoteResolver {
  constructor(private readonly users: UserLookupPort, private readonly notes: Repository<NoteOrmEntity>) {}
  async owner(row) { return this.users.findOneById(row.userId); }
  async run(rows) {${body}
  }
}`;
  return linesIn(checked, PATH, text).map((line) => line - 4);
}

test('a read for each row is a hit, whichever loop awaits it', () => {
  assert.deepEqual(
    at(`
for (const row of rows) await this.users.findOneById(row.userId);
for await (const row of rows) { const { id } = row; await this.notes.findOneBy({ id }); }
for (let i = 0; i < rows.length; i += 1) { const row = rows[i]; await manager.query('SELECT 1 FROM note WHERE id = $1', [row.id]); }
await Promise.all(rows.map(async (row) => this.queryBus.execute(new FindNoteQuery({ id: row.id }))));
for (const row of rows) names.push((await this.owner(row)).name);
for (; next < rows.length; next += 1) await this.users.findOneById(rows[next].userId);`),
    [1, 2, 3, 4, 5, 6],
  );
});

test('so is a write for each row, by a statement or by a helper that is handed the transaction', () => {
  assert.deepEqual(
    at(`
for (const row of rows) await manager.query('INSERT INTO note (id) VALUES ($1)', [row.id]);
for (const row of rows) await manager.getRepository(NoteOrmEntity).insert(toRecord(row));
for (const row of rows) await this.outbox.stageJob(manager, { payload: row.id });
await Promise.all(rows.map((row) => this.notes.update({ id: row.id }, { read: true })));`),
    [1, 2, 3, 4],
  );
});

test('a transaction calls its manager what it likes', () => {
  assert.deepEqual(
    at(`
await this.outbox.transaction(async (tx) => {
for (const row of rows) await tx.query('INSERT INTO note (id) VALUES ($1)', [row.id]);
for (const row of rows) await this.outbox.stageJob(tx, { payload: row.id });
for (const row of rows) await this.outbox.publish(row.id);
});`),
    [2, 3],
  );
});

test('a write whose answer the loop goes by may wait for each row', () => {
  assert.deepEqual(
    at(`
for (const row of rows) if (await insertUnderCap(manager, row)) left -= 1;`),
    [],
  );
});

test('a page, a batch, a list of the source and a retry are no rows', () => {
  assert.deepEqual(
    at(`
while (true) { const page = await this.notes.find({ take: 100, skip }); if (page.length === 0) break; skip += page.length; }
for (let start = 0; start < rows.length; start += 500) await this.notes.insert(rows.slice(start, start + 500));
for await (const batch of rows) await this.users.findManyByIds(batch);
for (const [organizationId, notes] of rows) await this.users.findAuthors(organizationId, notes.map((note) => note.id));
for (const state of NOTE_STATES) await this.notes.countBy({ state });
for (const row of rows) await retryOnVersionConflict(async () => this.notes.findOneBy({ id: row.id }));`),
    [],
  );
});

test('a list or a map named like a repository, a vendor and a read that is not of the row are no query for it', () => {
  assert.deepEqual(
    at(`
const users = new Map();
for (const row of rows) names.push(users.get(row.userId), rows.find((other) => other.id === row.parentId));
for (const row of rows) await this.mailer.send(row.email);
for (const row of rows) { await this.mailer.send(row.email); if (await this.users.isPaused()) break; }
source.pipe(map((row) => this.users.findOneById(row.id)));`),
    [],
  );
});

test('a reason above the loop’s query lets the rows go one at a time', () => {
  const named = { ...practice, id: 'read-per-row' };
  const body = (reason) => `
for (const row of rows) {
  // allow(read-per-row): ${reason}
  await this.notes.update({ id: row.id }, { position: next() });
}`;
  assert.deepEqual(at(body('each position counts the row before it'), named), []);
  assert.deepEqual(at(body('needed'), named), [3]);
});
