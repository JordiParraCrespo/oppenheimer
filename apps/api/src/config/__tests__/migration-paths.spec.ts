import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { entityGlobs } from '../entity-paths';
import { migrationFiles, migrationGlobs, modulesWithTables } from '../migration-paths';

/**
 * A module's tables and migrations are found wherever the module is: under the source root, or in
 * the `modules/` of another one. What breaks this: a pattern that knows the first place only. Boot
 * then skips the migrations of a module that moved inside another, and says nothing.
 */
const TABLES = [
  'hosts/database/host.orm-entity.ts',
  'sessions/database/work-session.orm-entity.ts',
  'sessions/modules/sharing/database/session-share.orm-entity.ts',
];
const MIGRATIONS = [
  'database/migrations/1790000000000-InitialSchema.ts',
  'sessions/modules/sharing/database/migrations/1791000000000-AddShares.ts',
  'hosts/database/migrations/1792000000000-AddHostNote.ts',
];
const NEITHER = [
  'database/migrations/initial-schema/hosts.ts',
  'hosts/database/migrations/1792000000000-AddHostNote.d.ts',
  'hosts/infrastructure/host.orm-entity.ts',
  'sessions/modules/work-session.orm-entity.ts',
];

describe('where the tables and the migrations of a module are', () => {
  let root = '';

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'migration-paths-'));
    for (const file of [...TABLES, ...MIGRATIONS, ...NEITHER]) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), '');
    }
  });

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  const found = (files: string[]) => files.map((file) => relative(root, file));

  it('finds the tables', () => {
    expect(found(globSync(entityGlobs(root))).sort()).toEqual(TABLES);
  });

  it('reads the migrations in the order of their timestamps, and has boot load the same', () => {
    expect(found(migrationFiles(root))).toEqual(MIGRATIONS);
    // TypeORM passes over a `.d.ts` by itself.
    const loaded = found(globSync(migrationGlobs(root))).filter((file) => !file.endsWith('.d.ts'));
    expect(loaded.sort()).toEqual([...MIGRATIONS].sort());
  });

  it('names each module with tables by its path, for the command that writes a migration', () => {
    expect(modulesWithTables(root).sort()).toEqual([
      'hosts',
      'sessions',
      'sessions/modules/sharing',
    ]);
  });
});
