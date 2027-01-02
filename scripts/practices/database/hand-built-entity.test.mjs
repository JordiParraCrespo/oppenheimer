import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './hand-built-entity.mjs';

const MODULE = 'apps/api/src/bookmarks';
const HANDLER = `${MODULE}/commands/save-bookmark/save-bookmark.command-handler.ts`;
const REPOSITORY = `${MODULE}/database/bookmark.repository.ts`;
const at = (path, text) => linesIn(practice, path, text);

const PROPS = 'props: { organizationId: row.organizationId, title: row.title }';

test('a handler that makes a new one goes round its rules and its event', () => {
  const made = `const bookmark = new BookmarkEntity({\n  id: randomUUID(),\n  ${PROPS},\n});`;
  assert.deepEqual(at(HANDLER, made), [1]);
  assert.deepEqual(at(HANDLER, made.replace('new BookmarkEntity', 'BookmarkEntity.create')), [1]);
  const named = 'const bookmark = BookmarkEntity.create({ id, props });';
  assert.deepEqual(at(HANDLER, named), [1]);
});

test('a repository that translates its rows itself, beside the mapper', () => {
  const translates = (made) =>
    at(REPOSITORY, `class R {\n  private toBookmark(row: Row) {\n    return ${made};\n  }\n}`);
  assert.deepEqual(translates(`BookmarkEntity.create({ id: row.id, ${PROPS} })`), [3]);
  assert.deepEqual(translates(`new BookmarkEntity({ id: row.id, ${PROPS} })`), [3]);
  assert.deepEqual(translates('this.mapper.toDomain(row)'), []);
});

test('a static method of the entity takes what a new one is made of', () => {
  for (const made of [
    'BookmarkEntity.createNew({ organizationId, title: command.title })',
    'BookmarkEntity.create({ organizationId, title: command.title })',
    'UserSettingsEntity.createDefault(userId)',
  ])
    assert.deepEqual(at(HANDLER, `const made = ${made};`), [], made);
});

test('the mapper, and the domain an entity belongs to, make it', () => {
  const made = `const bookmark = BookmarkEntity.create({ id: row.id, ${PROPS} });`;
  for (const path of [
    `${MODULE}/database/bookmark.mapper.ts`,
    `${MODULE}/domain/bookmark.entity.ts`,
    `${MODULE}/domain/bookmark-import.policy.ts`,
    `${MODULE}/__tests__/bookmark.repository.integration.spec.ts`,
    'packages/frontend/consumer/src/modules/bookmarks/bookmark.repository.ts',
  ]) {
    assert.deepEqual(at(path, made), [], path);
    assert.deepEqual(at(path, made.replace('BookmarkEntity.create', 'new BookmarkEntity')), []);
  }
});

test('a class makes itself, wherever it is shown', () => {
  const entity = (made) =>
    `class BookmarkEntity extends Entity<Props> {\n  static from(id, props) {\n    return ${made};\n  }\n}`;
  assert.deepEqual(at(HANDLER, entity('new BookmarkEntity({ id, props })')), []);
  assert.deepEqual(at(HANDLER, entity('BookmarkEntity.create({ id, props })')), []);
  assert.deepEqual(at(HANDLER, entity('new FolderEntity({ id, props })')), [3]);
});

test('what TypeORM stores, and what only takes something called props', () => {
  assert.deepEqual(at(REPOSITORY, 'const record = new BookmarkOrmEntity();'), []);
  assert.deepEqual(at(REPOSITORY, 'const row = BookmarkOrmEntity.of({ props });'), []);
  assert.deepEqual(at(HANDLER, `const text = this.cards.render({ ${PROPS} });`), []);
  assert.deepEqual(at(HANDLER, `const text = render({ ${PROPS} });`), []);
  assert.deepEqual(at(HANDLER, `const next = new SaveBookmarkCommand({ ${PROPS} });`), []);
});
