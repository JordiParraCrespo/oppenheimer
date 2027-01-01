import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice, { ACROSS_WORKSPACES } from './unscoped-read.mjs';

const API = 'apps/api/src';
const TABLES = {
  [`${API}/notes/database/note.orm-entity.ts`]: `@Entity('note')
export class NoteOrmEntity {
  organizationId!: string;
}`,
  [`${API}/hosts/database/host.orm-entity.ts`]: `@Entity('host')
export class HostOrmEntity {
  ownerUserId!: string;
}`,
  [`${API}/notes/database/word.orm-entity.ts`]: `@Entity('word')
export class WordOrmEntity {
  id!: string;
}`,
};

/** The lines hit among `members`, the methods of a repository, counted from the first of them. */
function linesIn(members, path = `${API}/notes/database/note.repository.ts`) {
  const text = `class NoteRepository extends ScopedRepositoryBase<NoteOrmEntity> {
  constructor(readonly repository: Repository<NoteOrmEntity>, readonly hosts: Repository<HostOrmEntity>) {}
${members}
}`;
  const named = { ...practice, id: 'unscoped-read' };
  return hitsIn(named, { ...TABLES, [path]: text }).map((hit) => Number(hit.split(':')[1]) - 2);
}

test('a workspace’s row read by its id alone is a hit, whichever way it is read', () => {
  const members = `
a(id) { return this.repository.query('SELECT body FROM "note" WHERE id = $1', [id]); }
b(id) { return this.repository.findOneBy({ id }); }
c(id) { return manager.find(NoteOrmEntity, { where: { id } }); }
d(id) { return manager.getRepository(NoteOrmEntity).createQueryBuilder('n').where('n.id = :id', { id }).getOne(); }
e(id) { return this.unscopedQuery('a job knows only the id').andWhere('note.id = :id', { id }).getOne(); }
f(id) { return manager.createQueryBuilder().select('n.body').from(NoteOrmEntity, 'n').getMany(); }`;
  assert.deepEqual(linesIn(members), [2, 3, 4, 5, 6, 7]);
});

test('one that has to cross workspaces says why above it', () => {
  const members = `
// allow(unscoped-read): the sweep runs for every workspace and is asked by nobody
a() { return this.repository.query('SELECT body FROM note WHERE "expiresAt" < now()'); }
// allow(unscoped-read): needed
b() { return this.repository.query('SELECT body FROM note WHERE "expiresAt" < now()'); }`;
  assert.deepEqual(linesIn(members), [5]);
});

test('one that starts from the scope, or holds the organization to a value, is not', () => {
  const members = `
a(scope) { return this.scopedQuery(scope).getMany(); }
b(scope) { return applyAccessScope(this.repository.createQueryBuilder('n'), NOTES, scope).getMany(); }
c(id, organizationId) { return this.repository.findOneBy({ id, organizationId }); }
d(scope) { return this.repository.count({ where: { organizationId: scope.organizationId } }); }
e(ids) { return this.repository.query('SELECT 1 FROM note n WHERE n."organizationId" = ANY($1::uuid[])', [ids]); }
f(ids) { return this.repository.createQueryBuilder('n').where('n.organizationId IN (:...ids)', { ids }).getMany(); }
g(a, b) { return this.repository.query('SELECT 1 FROM note WHERE ("organizationId", id) IN (SELECT * FROM unnest($1, $2))', [a, b]); }
h(id) { return this.repository.query('SELECT 1 FROM note JOIN (SELECT $1::uuid AS "organizationId") o USING ("organizationId")', [id]); }`;
  assert.deepEqual(linesIn(members), []);
});

test('the condition is followed through names: a constant, a list or a query that grows, ids of a scoped read', () => {
  const members = `
readonly mine = 'n."organizationId" = $1';
a(id) { return this.repository.query(\`SELECT 1 FROM note n WHERE \${this.mine}\`, [id]); }
b(id) { const where = []; where.push('"organizationId" = $1'); return this.repository.query(\`SELECT 1 FROM note WHERE \${where.join(' AND ')}\`, [id]); }
c(id) { const query = this.repository.createQueryBuilder('n'); query.andWhere('n.organizationId = :id', { id }); return query.getMany(); }
async d(scope) {
  const mine = await this.scopedQuery(scope).getMany();
  return this.repository.query('SELECT 1 FROM note WHERE id = ANY($1)', [mine.map((note) => note.id)]);
}`;
  assert.deepEqual(linesIn(members), []);
});

test('picking the column, joining on it or leaving one workspace out does not say whose rows are read', () => {
  const members = `
a(id) { return this.repository.findOne({ select: { organizationId: true }, where: { id } }); }
b(id) { return this.repository.query('SELECT n."organizationId" FROM note n JOIN note m ON m."organizationId" = n."organizationId" WHERE n.id = $1', [id]); }
c(organizationId) { return this.repository.findBy({ organizationId: Not(organizationId) }); }`;
  assert.deepEqual(linesIn(members), [2, 3, 4]);
});

test('another statement of the same method that names the workspace excuses nothing', () => {
  const members = `
async a(id, organizationId) {
  const notes = manager.getRepository(NoteOrmEntity);
  await manager.getRepository(NoteOrmEntity).createQueryBuilder('n').where('n.organizationId = :organizationId', { organizationId }).getOne();
  return notes.findOneBy({ id });
}`;
  assert.deepEqual(linesIn(members), [5]);
});

test('a host is read by its owner; a write, and a table that is nobody’s, are left alone', () => {
  const members = `
a(id) { return this.hosts.findOneBy({ id }); }
b(id, ownerUserId) { return this.hosts.findOneBy({ id, ownerUserId }); }
c(id) { return this.repository.query('UPDATE note SET body = NULL WHERE id IN (SELECT id FROM note WHERE id = $1)', [id]); }
d(id) { return this.repository.createQueryBuilder().delete().from(NoteOrmEntity).where('id = :id', { id }).execute(); }
e(id) { return manager.findOneBy(WordOrmEntity, { id }); }
f(notes, id) { return notes.find((note) => note.id === id); }`;
  assert.deepEqual(linesIn(members), [2]);
});

test('a listed method crosses as often as it is listed: once more is a hit, and so is an entry left behind', () => {
  const path = `${API}/telegram/database/telegram-account.repository.ts`;
  const read = 'await this.repository.findOneBy({ id });';
  const inListed = (body) => linesIn(`\nfindByHostForSystem(id) {\n${body}\n}`, path);
  assert.deepEqual(inListed(read), []);
  assert.deepEqual(inListed(`${read}\n${read}`), [3, 4]);
  assert.deepEqual(inListed(''), [-1]);
});

// A file moves without a look at the list, so `pnpm check:practices` runs this file on every branch.
test('every listed file is there', () => {
  const listed = Object.values(ACROSS_WORKSPACES).flatMap((files) => Object.keys(files));
  const missing = listed.filter(
    (path) => !existsSync(new URL(`../../../${API}/${path}`, import.meta.url)),
  );
  assert.deepEqual(missing, []);
});
