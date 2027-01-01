/**
 * A timestamp somebody picks is one another branch picks too, and two migrations
 * that share it run in whatever order the loader finds them. A migration in the
 * wrong folder is not found by whoever looks up a table where its module is. And
 * from one without a header nobody learns later why the table is as it is.
 *
 * All of it is asked of a migration this branch adds. One that is on main is
 * `rewritten-migration`.
 */
import ts from 'typescript';
import { moduleOf } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import {
  classOf,
  isMigration,
  isPermissionTable,
  newMigrations,
  statementsOf,
} from '../support/migrations.mjs';
import { tablesWritten } from '../support/statements.mjs';
import { ownersOf } from '../support/tables.mjs';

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

/** Whether a comment stands above the class, or above one of the constants that some have before it. */
function hasHeader(source) {
  const above = source.statements.slice(0, source.statements.indexOf(classOf(source)) + 1);
  return above.some(({ pos }) => ts.getLeadingCommentRanges(source.text, pos));
}

export default {
  rule: '.agents/rules/database-design.md#Migrations',
  fix: 'Move one whose time or folder was picked by hand out of `apps/api/src` (the command refuses while it is there) and make it with `pnpm migration:new <module> <PascalName>`, `shared` for one that changes the tables of several modules, and put the body in it: it writes the time and the folder itself, as in `apps/api/src/sessions/database/migrations/1797959405715-IndexSessionNames.ts`. Say above the class why it is there, as that one does.',
  reads: isMigration,
  prepare(tree) {
    const added = newMigrations(tree);
    return { added, owners: added.size > 0 ? ownersOf(tree) : new Map() };
  },
  file({ path, source, facts, textOf, hit }) {
    if (!facts.added.has(path)) return;
    const written = classOf(source);
    const [, typed] = path.split('/').at(-1).match(TYPED) ?? [];
    if (typed) hit(written, `\`${typed}\` was typed, and another branch may type the same`);
    if (!hasHeader(source)) hit(written, 'has no header that says why it is there');
    const migration = statementsOf(source).map(textOf).join(';').replace(/\s+/g, ' ');
    const why = misplaced(moduleOf(path), changedBy(migration, facts.owners));
    if (why) hit(written, why);
  },
};
