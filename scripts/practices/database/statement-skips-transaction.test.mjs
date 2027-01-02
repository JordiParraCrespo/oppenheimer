import assert from 'node:assert/strict';
import test from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './statement-skips-transaction.mjs';

const REPOSITORY = 'apps/api/src/notes/database/note.repository.ts';

const HEAD = [
  'class NoteRepository extends TypeOrmRepositoryBase<NoteEntity, NoteOrmEntity> {',
  'private readonly dataSource: DataSource; private readonly entities: EntityManager;',
  'private readonly tags: TagRepository;',
  'constructor(private readonly notes: Repository<NoteOrmEntity>, private readonly mapper: NoteMapper,',
  'private readonly users: UserRepositoryPort, private readonly outbox: OutboxService) { super(); }',
];

/** The lines a function holds that are refused, by its head and its end; `methods` stand beside it. */
function refusedIn([head, end], lines, methods = []) {
  const text = [...HEAD, ...methods, head, ...lines, end, '}'].join('\n');
  const first = HEAD.length + methods.length + 2;
  const hits = linesIn(practice, REPOSITORY, text);
  assert.deepEqual(hits, [...new Set(hits)], 'a line is hit once');
  return lines.filter((_, index) => hits.includes(first + index));
}

const TRANSACTION = ['edit(id) { return this.outbox.transaction(async (manager) => {', '}); }'];
const inTransaction = (lines, methods) => refusedIn(TRANSACTION, lines, methods);

test('a statement on the connection of the class, by each way there is to it', () => {
  const statements = [
    'await this.notes.update({ id }, { title });',
    'const note = await this.notes.findOneBy({ id });',
    'await this.notes.manager.query(LOCK, [id]);',
    'await this.dataSource.query(LOCK, [id]);',
    'await this.entities.query(LOCK, [id]);',
    'await this.dataSource.getRepository(NoteOrmEntity).delete({ id });',
    'await this.notes.createQueryBuilder().update().set({ title }).execute();',
    'return rows.map((row) => this.notes.save(row));',
  ];
  assert.deepEqual(inTransaction(statements), statements);
});

test('a statement of the manager, and what asks the database nothing', () => {
  const right = [
    'await manager.query(LOCK, [id]);',
    'await manager.getRepository(NoteOrmEntity).update({ id }, { title });',
    'await manager.withRepository(this.notes).update({ id }, { title });',
    'await manager.getRepository(this.notes.target).insert(this.notes.create({ title }));',
    'const columns = this.notes.metadata.columns.map(({ propertyName }) => propertyName);',
    'const { tableName } = this.dataSource.getMetadata(NoteOrmEntity);',
    'const changed = this.notes.merge(note, { title });',
    'const name = nameOf(this.notes.target);',
    'return this.mapper.toDomain(row);',
  ];
  assert.deepEqual(inTransaction(right), []);
});

test('a method, a port or the outbox that is not handed the manager', () => {
  const statements = [
    'const name = await this.users.findOneById(id).then(nameOf);',
    'await this.tags.deleteOf(id);',
    'await this.outbox.stageEvents(note.domainEvents);',
    'await this.outbox.transaction(async (own) => own.query(LOCK, [manager]));',
    'const note = await this.findOneById(id);',
    'await this.insert(note);',
    'await this.saveIf(note, { status });',
    'await super.save(note);',
    'await this.delete(note);',
    'return this.scopedQuery(scope).andWhere(MINE).getMany();',
  ];
  assert.deepEqual(inTransaction(statements), statements);
  const right = [
    'const user = await this.users.findOneById(id, manager);',
    'await this.outbox.stageEvents(manager, note.domainEvents);',
    'await this.write({ manager, note });',
    'await super.save(note, manager);',
    'return this.toOption(row);',
  ];
  const write = 'write({ manager = this.notes.manager, note }) { return this.notes.save(note); }';
  assert.deepEqual(inTransaction(right, [write]), []);
});

test('a method of the class counts by what it runs when no manager is given', () => {
  const methods = [
    'private byId(id) { return this.notes.findOneBy({ id }); }',
    'private tagsOf(ids, manager: EntityManager = this.notes.manager) { return manager.find(Tag, ids); }',
    'private async both(id) { return [await this.byId(id), await this.tagsOf([id])]; }',
    'private walk(node) { return node.parent ? this.walk(node.parent) : node.title; }',
    'private table(name = this.notes.metadata.tableName) { return name; }',
    'save(note) { return super.save(touched(note)); }',
  ];
  const lines = [
    'await this.byId(id);',
    'await this.tagsOf([id]);',
    'await this.both(id);',
    'await this.save(note);',
    'this.walk(note);',
    'this.table();',
    'await this.tagsOf([id], manager);',
  ];
  assert.deepEqual(inTransaction(lines, methods), lines.slice(0, 4));
});

test('a query runs with the word that runs it, wherever it was put together', () => {
  const words = 'getOne getMany getRawMany getCount getExists stream execute'.split(' ');
  const each = words.map((word) => `return this.unscopedQuery(WHY).${word}();`);
  assert.deepEqual(inTransaction(each), each);
  const lines = [
    'const own = this.scopedQuery(scope).select("note.id");',
    'await manager.query("DELETE FROM tag WHERE note IN (" + own.getQuery() + ")");',
    'const [sql] = this.notes.createQueryBuilder("note").getQueryAndParameters();',
    'const every = this.unscopedQuery(WHY).getQuery();',
    'const notes = this.dataSource.getRepository(NoteOrmEntity);',
    'await own.andWhere(MINE).getMany();',
    'await notes.update({ id }, { title });',
  ];
  assert.deepEqual(inTransaction(lines), lines.slice(5));
  const before = [
    'edit(id, query) { const notes = this.dataSource.getRepository(NoteOrmEntity);',
    'const query = this.scopedQuery(scope); return this.outbox.transaction(async (manager) => {',
  ].join(' ');
  const inside = ['await notes.update({ id }, { title });', 'await query.getMany();'];
  assert.deepEqual(refusedIn([before, '}); }'], inside), inside);
});

test('a constant is the closest one of its name, and a parameter is none', () => {
  const before =
    'edit(id) { const query = this.scopedQuery(scope); return this.outbox.transaction(async (manager) => {';
  const lines = [
    'const query = manager.createQueryBuilder(NoteOrmEntity);',
    'await query.getMany();',
  ];
  assert.deepEqual(refusedIn([before, '}); }'], lines), []);
  assert.deepEqual(refusedIn([before, '}); }'], ['pageOf((query) => query.getMany());']), []);
  assert.deepEqual(
    inTransaction(['const query = query.where(MINE);', 'await query.getMany();']),
    [],
  );
});

test('a connection handed to a helper', () => {
  const wrong = [
    'await sentSince(this.notes, since);',
    'await sentSince(this.notes.manager, since);',
  ];
  const right = [
    'await sentSince(manager.getRepository(NoteOrmEntity), since);',
    'await copyInto(manager, this.notes);',
    'const table = quoted(this.notes.metadata);',
    'const note = toNote(this.mapper, row);',
  ];
  assert.deepEqual(inTransaction([...wrong, ...right]), wrong);
});

test('whoever is handed a manager is in its transaction', () => {
  const statement = ['await this.notes.update({ id }, { title });'];
  const inside = [
    ['private write(manager: EntityManager, id) {', '}'],
    ['private write(id, manager: NoteTransaction) {', '}'],
    ['private write(tx: EntityManager, id) {', '}'],
    ['edit(id) { return this.notes.serialized(async (manager) => {', '}); }'],
    ['edit(id) { return this.dataSource.transaction("SERIALIZABLE", async (tx) => {', '}); }'],
    ['edit(id) { return this.outbox.writeWithEvents([note], async (tx) => {', '}); }'],
    ['edit(id) { return this.outbox.transaction(async () => {', '}); }'],
  ];
  for (const around of inside) assert.deepEqual(refusedIn(around, statement), statement, around[0]);
  const outside = [
    ['edit(id) {', '}'],
    ['save(id, manager?: EntityManager) { if (!manager) {', '} }'],
    ['save(id, manager: EntityManager = this.notes.manager) {', '}'],
    ['edit(id) { return retryOnVersionConflict(async () => {', '}); }'],
  ];
  for (const around of outside) assert.deepEqual(refusedIn(around, statement), [], around[0]);
});

test('a savepoint has the manager of the transaction around it, by either name', () => {
  const lines = [
    'await this.users.touch(manager, id);',
    'await this.users.touch(inner, id);',
    'await this.users.touch(id);',
  ];
  const savepoint = [
    'edit(id) { return this.outbox.transaction((manager) => manager.transaction(async (inner) => {',
    '})); }',
  ];
  assert.deepEqual(refusedIn(savepoint, lines), lines.slice(2));
});

test('`this` of an object that is no class says nothing', () => {
  const text =
    'export const notes = { edit(manager: EntityManager) { return this.rows.find(); } };';
  assert.deepEqual(linesIn(practice, REPOSITORY, text), []);
});
