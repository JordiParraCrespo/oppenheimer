/**
 * A timestamp somebody picks is one another branch picks too, and two migrations
 * that share it run in whatever order the loader finds them. A migration in the
 * wrong folder is not found by whoever looks up a table where its module is.
 *
 * Only a migration this branch adds is asked: one that ran keeps its name.
 */
import ts from 'typescript';
import {
  isMigration,
  isPermissionTable,
  newMigrations,
  statementsOf,
} from './support/migrations.mjs';
import { tablesWritten } from './support/statements.mjs';
import { moduleOf, ownersOf } from './support/tables.mjs';

/** A round second, or the few after one; a clock answers one of these once in 900 times. */
const TYPED = /^(\d+(?:000|0000\d))-/;

const SHAPED =
  /\b(?:(?:CREATE|ALTER|DROP) TABLE|CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?"?\w+"? ON)(?: IF (?:NOT )?EXISTS)?(?: ONLY)? "?(\w+)/gi;

/** `src/database/migrations`, for the ones that change the tables of several modules. */
const SHARED = 'database';

/** The tables a migration changes, by the module that owns them: undefined for one no module declares. */
function changedBy(migration, owners) {
  const shaped = [...migration.matchAll(SHAPED)].map(([, table]) => table);
  const tables = [...shaped, ...tablesWritten(migration)];
  return new Map(
    tables.filter((table) => !isPermissionTable(table)).map((table) => [owners.get(table), table]),
  );
}

/** Why a migration is not in the folder of what it changes; undefined when it is. */
function misplaced(folder, changed) {
  if (folder === SHARED) {
    const [owner] = changed.keys();
    const isOneModules = changed.size === 1 && owner;
    return isOneModules ? `is shared, and changes tables of \`${owner}\` alone` : undefined;
  }
  const [owner, table] = [...changed].find(([module]) => module && module !== folder) ?? [];
  return owner && `is in \`${folder}\`, and changes \`${table}\`, a table of \`${owner}\``;
}

export default {
  rule: '.agents/rules/database-design.md#Migrations',
  fix: 'Make it with `pnpm migration:new <module> <PascalName>`, `shared` for one that changes the tables of several modules, and move the body across: it writes the time and the folder itself, as in `apps/api/src/sessions/database/migrations/1797959405715-IndexSessionNames.ts`.',
  reads: isMigration,
  prepare(tree) {
    const added = newMigrations(tree);
    return { added, owners: added.size > 0 ? ownersOf(tree) : new Map() };
  },
  file({ path, source, facts, textOf, hit }) {
    if (!facts.added.has(path)) return;
    const [, typed] = path.split('/').at(-1).match(TYPED) ?? [];
    const written = source.statements.find(ts.isClassDeclaration);
    if (typed) hit(written, `\`${typed}\` was typed, and another branch may type the same`);
    const migration = statementsOf(source).map(textOf).join(';').replace(/\s+/g, ' ');
    const why = misplaced(moduleOf(path), changedBy(migration, facts.owners));
    if (why) hit(written, why);
  },
};
