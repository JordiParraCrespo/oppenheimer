import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './block-without-its-base.mjs';

const MODULE = 'apps/api/src/bookmarks';
const COMMAND = `${MODULE}/commands/rename-bookmark/rename-bookmark.command.ts`;
const QUERY = `${MODULE}/queries/find-bookmark/find-bookmark.query.ts`;
const ENTITY = `${MODULE}/domain/bookmark.entity.ts`;
const VALUE = `${MODULE}/domain/value-objects/bookmark-url.value-object.ts`;
const EVENT = `${MODULE}/domain/events/bookmark-renamed.domain-event.ts`;

const at = (path, text) => linesIn(practice, path, text);

test('a class as the documentation of Nest shows it has none of what our base gives', () => {
  const fields = '{ constructor(readonly id: string, readonly title: string) {} }';
  assert.deepEqual(at(COMMAND, `export class RenameBookmarkCommand ${fields}`), [1]);
  const typed = `export class RenameBookmarkCommand extends Command<string> ${fields}`;
  assert.deepEqual(at(COMMAND, `import { Command } from '@nestjs/cqrs';\n${typed}`), [2]);
  assert.deepEqual(at(QUERY, `export class FindBookmarkQuery implements IQuery ${fields}`), [1]);
  assert.deepEqual(at(QUERY, `export class FindBookmarkQuery extends Query<Row> ${fields}`), [1]);
  assert.deepEqual(at(EVENT, `export class BookmarkRenamedDomainEvent ${fields}`), [1]);
  const alike = `export class BookmarkRenamedDomainEvent implements DomainEvent ${fields}`;
  assert.deepEqual(at(EVENT, alike), [1]);
});

test('an entity and a value object on no base never run validate()', () => {
  const fields = '{ constructor(private props: BookmarkProps) {} }';
  assert.deepEqual(at(ENTITY, `export class BookmarkEntity ${fields}`), [1]);
  assert.deepEqual(at(VALUE, `export class BookmarkUrl ${fields}`), [1]);
  assert.deepEqual(at(ENTITY, 'export class BookmarkEntity extends ValueObject<string> {}'), [1]);
});

test('each kind on a base of its own', () => {
  for (const [path, base] of [
    [COMMAND, 'CommandBase'],
    [QUERY, 'QueryBase'],
    [ENTITY, 'Entity<BookmarkProps>'],
    [ENTITY, 'AggregateRoot<BookmarkProps>'],
    [ENTITY, 'VersionedAggregateRoot<BookmarkProps>'],
    [VALUE, 'ValueObject<string>'],
    [EVENT, 'DomainEvent'],
  ])
    assert.deepEqual(at(path, `export class Bookmark extends ${base} {}`), [], base);
});

test('a base of ours in between is asked for its own', () => {
  const both = (base) => `abstract class Saved ${base} {}\nexport class Bookmark extends Saved {}`;
  assert.deepEqual(at(ENTITY, both('extends AggregateRoot<Props>')), []);
  assert.deepEqual(at(ENTITY, both('')), [1]);
  const beside = "import { SavedEntity } from './saved.entity';\n";
  assert.deepEqual(at(ENTITY, `${beside}export class Bookmark extends SavedEntity {}`), []);
});

test('a type and a function in the place of the class', () => {
  const branded = "export type BookmarkUrl = string & { readonly kind: 'url' };";
  const parsed = 'export const parseUrl = (text: string) => text as BookmarkUrl;';
  assert.deepEqual(at(VALUE, `${branded}\n${parsed}`), [1]);
  assert.deepEqual(at(EVENT, 'export interface BookmarkRenamedDomainEvent { title: string }'), [1]);
});

test('a field of the base is made once, by the base', () => {
  const entity = (field) =>
    at(ENTITY, `export class BookmarkEntity extends AggregateRoot<Props> {\n  ${field}\n}`);
  assert.deepEqual(entity('protected _id = randomUUID();'), [2]);
  assert.deepEqual(entity('protected readonly props!: Props;'), [2]);
  assert.deepEqual(entity('declare protected readonly props: Props;'), []);
  assert.deepEqual(entity('private renamedAt: Date | null = null;'), []);
  const url = 'export class BookmarkUrl extends ValueObject<string> {\n  readonly props = {};\n}';
  assert.deepEqual(at(VALUE, url), [2]);
  // A command has no `props` of its base's: this one is its own.
  const command = 'export class SaveCommand extends CommandBase {\n  readonly props: Props;\n}';
  assert.deepEqual(at(COMMAND, command), []);
});

test('the files beside them have bases of their own, or none', () => {
  const plain = 'export class Bookmark {}';
  for (const path of [
    `${MODULE}/database/bookmark.orm-entity.ts`,
    `${MODULE}/commands/rename-bookmark/rename-bookmark.command-handler.ts`,
    `${MODULE}/domain/__tests__/bookmark.entity.ts`,
    'packages/frontend/consumer/src/modules/bookmarks/bookmark.entity.ts',
  ])
    assert.deepEqual(at(path, plain), [], path);
});
