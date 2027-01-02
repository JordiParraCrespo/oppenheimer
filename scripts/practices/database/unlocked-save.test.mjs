import assert from 'node:assert/strict';
import test from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './unlocked-save.mjs';

const REPOSITORY = 'apps/api/src/notes/database/note.repository.ts';

/** The lines hit in the methods of a repository over `NoteOrmEntity`; the first is on line 3. */
const linesOf = (...methods) =>
  linesIn(
    practice,
    REPOSITORY,
    [
      'class NoteRepository extends TypeOrmRepositoryBase {',
      'constructor(private readonly notes: Repository<NoteOrmEntity>) {}',
      ...methods,
      '}',
    ].join('\n'),
  );

test('a whole row saved from a copy read before, by whichever way TypeORM is reached', () => {
  const lines = linesOf(
    'async a(note) { await this.notes.save(toRecord(note)); }',
    'async b(note) { return super.save(note); }',
    'async c(note) { await this.outbox.transaction(async (manager) => {',
    '  await manager.getRepository(NoteOrmEntity).save(toRecord(note));',
    '  await manager.save(toRecord(note));',
    '}); }',
  );
  assert.deepEqual(lines, [3, 4, 6, 7]);
});

test('an update given the whole record writes every column too, and one given its columns does not', () => {
  const lines = linesOf(
    'async a(note) { await this.notes.update({ id: note.id }, this.mapper.toPersistence(note)); }',
    'async b(note) { await this.notes.upsert(this.mapper.toRecord(note), ["id"]); }',
    'async c(note) { await query.update(NoteOrmEntity).set({ ...toRecord(note), at }).execute(); }',
    'async d(note) { await this.notes.update({ id: note.id }, { title: note.title }); }',
    'async e(note) { await this.notes.insert(this.mapper.toPersistence(note)); }',
    'async f(note) { await this.lockNote(manager, id); await notes.update(id, toRecord(note)); }',
  );
  assert.deepEqual(lines, [3, 4, 5]);
});

test('a row locked, changed and saved in one method', () => {
  const save = 'await repository.save(toRecord(note));';
  const inTransaction = (read) =>
    `async edit(id) { await this.outbox.transaction(async (manager) => {
      const repository = manager.getRepository(NoteOrmEntity);
      ${read}
      ${save}
    }); }`;
  const reads = [
    'const note = await repository.findOne({ where: { id }, lock: { mode } });',
    'await manager.query(`SELECT 1 FROM note WHERE id = $1 FOR NO KEY UPDATE`, [id]);',
    'await this.lockNote(manager, id);',
  ];
  for (const read of reads) assert.deepEqual(linesOf(inTransaction(read)), [], read);
  const byHelper = inTransaction('const note = await this.rowFor(manager, id);');
  const helper = 'async rowFor(manager, id) { return manager.findOne(Note, { lock: { mode } }); }';
  assert.deepEqual(linesOf(byHelper, helper), []);
  assert.deepEqual(linesOf(byHelper), [6]);
  const apart = inTransaction('const note = await this.rowFor(id);');
  assert.deepEqual(linesOf(apart, helper), [6], 'the lock of another transaction');
  assert.deepEqual(linesOf(inTransaction('// under the lock: nobody else saves it')), [6]);
  assert.deepEqual(linesOf(inTransaction('const note = await repository.findOneBy({ id });')), [6]);
});

test('a transaction calls its manager what it likes', () => {
  const editing = (read) =>
    `async edit(id) { await this.outbox.transaction(async (tx) => {
      ${read}
      await tx.save(toRecord(note));
    }); }`;
  const helper =
    'async rowFor(tx: EntityManager, id) { return tx.findOne(Note, { lock: { mode } }); }';
  assert.deepEqual(linesOf(editing('const note = await this.rowFor(tx, id);'), helper), []);
  assert.deepEqual(linesOf(editing('const note = await this.rowFor(id);'), helper), [5]);
  const given = 'async save(note, tx: EntityManager) { await tx.save(toRecord(note)); }';
  assert.deepEqual(linesOf(given), []);
  assert.deepEqual(linesOf(given.replace('EntityManager', 'NoteTransaction')), []);
});

test('a lock that a helper takes only after the save, or for other work, is none', () => {
  const place =
    'async place(manager, id) { await manager.query(`SELECT 1 FROM note FOR UPDATE`); }';
  const placed = linesOf(
    'async save(note) { return this.outbox.transaction(async (manager) => {',
    '  await manager.save(NoteOrmEntity, toRecord(note));',
    '  if (note.placement) await this.place(manager, note.id);',
    '}); }',
    place,
  );
  assert.deepEqual(placed, [4]);
  const asArgument =
    'async add(manager) { await this.place(id, await manager.save(toRecord(note))); }';
  assert.deepEqual(linesOf(asArgument, place), [3]);

  const withNote =
    'async withNote(id, work) { await this.outbox.transaction(async (manager) => { await this.place(manager, id); await manager.query(`SELECT 1 FROM note FOR UPDATE`); await work(manager); }); }';
  const handed = linesOf(
    'async edit(id) {',
    '  await this.withNote(id, async (manager) => { await manager.save(toRecord(note)); });',
    '  await this.notes.save(toRecord(note));',
    '}',
    withNote,
  );
  assert.deepEqual(handed, [5]);
});

test('on the manager it was given, a method leaves the lock to its caller', () => {
  const lines = linesOf(
    'async save(note: NoteEntity, manager?: EntityManager) {',
    '  if (!manager) return super.save(note);',
    '  await manager.getRepository(NoteOrmEntity).save(toRecord(note));',
    '}',
  );
  assert.deepEqual(lines, [4]);
});

test('a save of the repository’s own, or of another port, says what it writes', () => {
  const lines = linesOf(
    'async rename(note) { await this.save(note, note.version); }',
    'async copy(note) { await this.copies.save(note); }',
  );
  assert.deepEqual(lines, []);
});
