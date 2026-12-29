import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { modulesIn } from '../../__tests__/api-modules.spec-support';
import { entityGlobs } from '../entity-paths';
import {
  MODULE_FOLDERS,
  migrationFiles,
  migrationGlobs,
  newMigrationDir,
} from '../migration-paths';

const SOURCE_ROOT = resolve(__dirname, '../..');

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
  'sessions/modules/sharing/modules/links/database/link.orm-entity.ts',
];

/** What the build writes for each file: the server has these and no other. */
const compiled = (files: string[], ending: string) =>
  files.map((file) => file.replace(/\.ts$/, ending));

describe('where the tables and the migrations of a module are', () => {
  let scratch = '';
  let root = '';
  let built = '';

  beforeAll(() => {
    scratch = mkdtempSync(join(tmpdir(), 'migration-paths-'));
    root = join(scratch, 'src');
    built = join(scratch, 'dist');
    const files = [...TABLES, ...MIGRATIONS];
    const beside = ['.js', '.js.map'].flatMap((ending) => compiled(files, ending));
    for (const path of [
      ...[...files, ...NEITHER].map((file) => join(root, file)),
      ...beside.map((file) => join(built, file)),
    ]) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, '');
    }
  });

  afterAll(() => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });

  const found = (files: string[], under = root) => files.map((file) => relative(under, file));

  // The checks ask `api-modules.cjs`, which the build has not. What breaks this: a place for a
  // module that only one of the two knows. One that this tree has not shows once the API has it.
  it.each([
    { of: 'this tree', src: () => root, besideThem: ['database'] },
    { of: 'the API', src: () => SOURCE_ROOT, besideThem: ['__tests__', 'config', 'database'] },
  ])(
    'looks in each module of $of that the checks know, and nowhere else',
    ({ src, besideThem }) => {
      const folders = globSync(MODULE_FOLDERS, { cwd: src(), withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => relative(src(), join(entry.parentPath, entry.name)));
      expect(folders.sort()).toEqual([...modulesIn(src()), ...besideThem].sort());
    },
  );

  it('finds the tables', () => {
    expect(found(globSync(entityGlobs(root))).sort()).toEqual(TABLES);
  });

  it('reads the migrations in the order of their timestamps, and has boot load the same', () => {
    expect(found(migrationFiles(root))).toEqual(MIGRATIONS);
    // TypeORM passes over a `.d.ts` by itself.
    const loaded = found(globSync(migrationGlobs(root))).filter((file) => !file.endsWith('.d.ts'));
    expect(loaded.sort()).toEqual([...MIGRATIONS].sort());
  });

  // What breaks this: a pattern for TypeScript alone. The server has only what the build wrote.
  it('finds the same in the build', () => {
    const loaded = (globs: string[]) => found(globSync(globs), built).sort();
    expect(loaded(entityGlobs(built))).toEqual(compiled(TABLES, '.js'));
    expect(loaded(migrationGlobs(built))).toEqual(compiled(MIGRATIONS, '.js').sort());
  });

  it.each([
    ['shared', 'database/migrations'],
    ['sessions', 'sessions/database/migrations'],
    ['sessions/modules/sharing', 'sessions/modules/sharing/database/migrations'],
  ])('writes a new migration of %s to %s', (owner, folder) => {
    expect(newMigrationDir(root, owner)).toBe(join(root, folder));
  });

  it.each(['sesions', 'sessions/modules', '../hosts', ''])('knows no module "%s"', (owner) => {
    expect(newMigrationDir(root, owner)).toBeUndefined();
  });
});
