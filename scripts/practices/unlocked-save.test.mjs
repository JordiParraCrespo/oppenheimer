import assert from 'node:assert/strict';
import test from 'node:test';
import { linesIn } from './support/harness.mjs';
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
  assert.deepEqual(linesOf(inTransaction('const note = await repository.findOneBy({ id });')), [6]);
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
