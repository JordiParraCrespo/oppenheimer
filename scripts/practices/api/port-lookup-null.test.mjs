import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './port-lookup-null.mjs';

const PORT = 'apps/api/src/projects/database/project.repository.port.ts';
const at = (member, path = PORT) => linesIn(practice, path, `interface Port { ${member} }`);

test('a lookup that may find nothing answers an Option', () => {
  for (const word of ['find', 'get', 'load', 'read', 'lookup']) {
    assert.deepEqual(at(`${word}(slug: string): Promise<ProjectEntity | null>;`), [1], word);
  }
  assert.deepEqual(at('findCutoff(userId: string): Promise<Date | undefined>;'), [1]);
  assert.deepEqual(at('findOneBySlug(slug: string): Promise<Option<ProjectEntity>>;'), []);
});

test('a null inside the row, or among the arguments, is the row', () => {
  assert.deepEqual(at('findPage(after: Cursor | null): Promise<{ next: Cursor | null }>;'), []);
});

test('a write that says what it claimed is no lookup', () => {
  assert.deepEqual(at('claimWake(id: string): Promise<number | null>;'), []);
  assert.deepEqual(at('readerForSystem(id: string): Promise<Reader | null>;'), []);
});

test('a port to something other than our tables may answer null', () => {
  const vendor = 'apps/api/src/slack/infrastructure/slack-web-api.port.ts';
  assert.deepEqual(at('findUser(id: string): Promise<string | null>;', vendor), []);
});
