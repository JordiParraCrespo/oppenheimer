import { existsSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';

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

/** The folder of the migrations that change more than one module's tables. */
export const SHARED_MIGRATIONS = join('database', 'migrations');

/** The globs TypeORM loads migrations from, under the source (or compiled) root. */
export function migrationGlobs(root: string): string[] {
  return [`${root}/*/database/migrations/*{.ts,.js}`, `${root}/database/migrations/*{.ts,.js}`];
}

/** The folder a module's migrations live in, under root. */
export function moduleMigrationsDir(root: string, module: string): string {
  return join(root, module, 'database', 'migrations');
}

/**
 * Every migration's TypeScript file under root, sorted by file name: the
 * timestamp leads it, so this is the order TypeORM applies them in.
 */
export function migrationFiles(root: string): string[] {
  const modules = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => moduleMigrationsDir(root, entry.name));
  const dirs = [join(root, SHARED_MIGRATIONS), ...modules].filter((dir) => existsSync(dir));
  return dirs
    .flatMap((dir) =>
      readdirSync(dir, { withFileTypes: true })
        .filter(
          (entry) => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts'),
        )
        .map((entry) => join(dir, entry.name)),
    )
    .sort((a, b) => basename(a).localeCompare(basename(b)));
}
