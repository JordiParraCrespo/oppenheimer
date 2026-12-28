import { globSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

/**
 * Where migrations live. A migration that changes one module's tables lives in
 * that module, `<module>/database/migrations/`; one that changes several (the
 * initial schema among them) lives in `database/migrations/`. TypeORM orders
 * them all by the timestamp in their class name, whichever folder holds them,
 * and records them by that name, so moving one changes neither its order nor
 * whether a database already ran it.
 *
 * Every reader takes them from here: the app at boot, the TypeORM CLI, the
 * integration suites, the timestamp meta-test and `migration:new`.
 */

/**
 * Where a module is, under the source (or compiled) root: in it, or in the `modules/` of another.
 * `entity-paths.ts` finds the tables by the same.
 */
export const MODULE_FOLDERS = ['*', '*/modules/*'];

/** The folder of the migrations that change more than one module's tables. */
export const SHARED_MIGRATIONS = join('database', 'migrations');

/** Every folder that holds migrations, under the source (or compiled) root. */
const MIGRATION_FOLDERS = [
  ...MODULE_FOLDERS.map((module) => moduleMigrationsDir('', module)),
  SHARED_MIGRATIONS,
];

/** The globs TypeORM loads migrations from, under the source (or compiled) root. */
export function migrationGlobs(root: string): string[] {
  return MIGRATION_FOLDERS.map((folder) => `${root}/${folder}/*{.ts,.js}`);
}

/** The folder a module's migrations live in, under root. */
export function moduleMigrationsDir(root: string, module: string): string {
  return join(root, module, 'database', 'migrations');
}

/** The modules that keep tables, each by its path under root: `sessions`, `sessions/modules/hosts`. */
export function modulesWithTables(root: string): string[] {
  const folders = MODULE_FOLDERS.map((module) => join(module, 'database'));
  return globSync(folders, { cwd: root }).map((folder) => dirname(folder));
}

/**
 * Every migration's TypeScript file under root, sorted by file name: the
 * timestamp leads it, so this is the order TypeORM applies them in.
 */
export function migrationFiles(root: string): string[] {
  const files = MIGRATION_FOLDERS.map((folder) => join(folder, '*.ts'));
  return globSync(files, { cwd: root })
    .filter((file) => !file.endsWith('.d.ts'))
    .map((file) => join(root, file))
    .sort((a, b) => basename(a).localeCompare(basename(b)));
}
