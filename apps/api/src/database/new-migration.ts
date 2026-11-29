import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { migrationFiles, moduleMigrationsDir, SHARED_MIGRATIONS } from '../config/migration-paths';
import { newMigrationFile } from './migration-file';

/**
 * `pnpm migration:new <module> <PascalName>`: writes the skeleton of a new
 * migration in the module whose tables it changes, or with `shared` in
 * `database/migrations/` when it changes several modules' tables.
 */
const SOURCE_ROOT = resolve(__dirname, '..');
const USAGE =
  'Usage: pnpm migration:new <module> <PascalName>   (module: a folder under apps/api/src, or shared)';

/** The workspace root, found by its `pnpm-workspace.yaml`, so the path printed reads from there. */
function workspaceRoot(from: string): string {
  for (let dir = from; dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(resolve(dir, 'pnpm-workspace.yaml'))) return dir;
  }
  return process.cwd();
}

const [owner = '', name = ''] = process.argv.slice(2).filter((arg) => arg !== '--');
const shared = owner === 'shared';
if (
  !shared &&
  (!/^[a-z][a-z0-9-]*$/.test(owner) || !existsSync(resolve(SOURCE_ROOT, owner, 'database')))
) {
  console.error(`"${owner}" is not a module with a database folder.\n${USAGE}`);
  process.exit(1);
}
const existing = migrationFiles(SOURCE_ROOT).map((path) => basename(path));
const file = newMigrationFile(name, Date.now(), existing);

if ('error' in file) {
  console.error(`${file.error}\n${USAGE}`);
  process.exit(1);
}

const dir = shared
  ? resolve(SOURCE_ROOT, SHARED_MIGRATIONS)
  : moduleMigrationsDir(SOURCE_ROOT, owner);
mkdirSync(dir, { recursive: true });
const path = resolve(dir, file.fileName);
writeFileSync(path, file.source, { flag: 'wx' });
console.log(`Created ${relative(workspaceRoot(__dirname), path)} (${file.className})`);
