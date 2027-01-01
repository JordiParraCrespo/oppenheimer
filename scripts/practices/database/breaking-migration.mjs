/**
 * A rollback brings back the images and never the schema, and a deploy runs the
 * two releases side by side for a while. So the release before a migration still
 * has to read and write on what it leaves, and a statement that takes something
 * away says why it can.
 *
 * Only a migration this branch adds is asked: the others are history, the ones
 * that moved to another folder too. A new constraint, which may refuse what the
 * release before writes, is a reviewer's.
 */
import {
  isMigration,
  isPermissionTable,
  newMigrations,
  statementsOf,
} from '../support/migrations.mjs';

const TAKES_AWAY = [
  [/\bDROP TABLE\b/i, 'drops a table'],
  [/\bDROP COLUMN\b/i, 'drops a column'],
  [/\bALTER TABLE .*\bRENAME (?!CONSTRAINT\b)/is, 'renames what is read by its name'],
  [/\bSET DATA TYPE\b|\bALTER COLUMN \S+ TYPE\b/i, 'retypes a column'],
  [/\bDROP DEFAULT\b/i, 'drops a default the release before inserts with'],
  // Postgres refuses an `ON CONFLICT (…)` that no unique index or key answers.
  [
    /\bDROP (?:CONSTRAINT|INDEX)(?: CONCURRENTLY)?(?: IF EXISTS)? "?(?:UQ|PK)_/i,
    'drops a uniqueness the release before may upsert on',
  ],
  [/\b(DELETE\s+FROM|TRUNCATE)\b/i, 'deletes rows'],
];

/** `ADD COLUMN "x" numeric(5, 2) NOT NULL`, `ALTER COLUMN "x" SET NOT NULL`: the column, and what is said of it. */
const COLUMN =
  /\b(?:ADD(?: COLUMN)?|ALTER COLUMN)(?: IF NOT EXISTS)? (?!CONSTRAINT\b)"?(\w+)"? ((?:\([^)]*\)|[^,;(])*)/gi;
const UPDATE = /\bUPDATE\s+"?(\w+)"?(?:\s+(?:AS\s+)?\w+)?\s+SET\b(.*)/is;

const CREATED = /\bCREATE (?:\w+ )?TABLE (?:IF NOT EXISTS )?"?(\w+)/gi;
const TABLE = /\b(?:TABLE|FROM|UPDATE|TRUNCATE)\s+(?:IF EXISTS )?"?(\w+)/i;

const columnsIn = (sql) => [...sql.matchAll(COLUMN)].map(([, name, says]) => ({ name, says }));

/** The column a statement no longer lets anybody leave out, when nothing fills it for the release before. */
function columnRequired(sql, migration) {
  const isFilled = (name) =>
    columnsIn(migration).some((c) => c.name === name && /\b(DEFAULT|GENERATED)\b/i.test(c.says));
  const isRequired = ({ says }) => /(?<!DROP )NOT NULL\b/i.test(says);
  return columnsIn(sql).find((column) => isRequired(column) && !isFilled(column.name))?.name;
}

/** The table whose stored values a statement changes; filling a column the migration adds changes none. */
function tableRewritten(sql, migration) {
  const [, table, assignments] = sql.match(UPDATE) ?? [];
  if (!table || isPermissionTable(table)) return undefined;
  const added = columnsIn(migration).map(({ name }) => name);
  const set = [...assignments.matchAll(/(?:^|,)\s*"?(\w+)"?\s*=/g)].map(([, name]) => name);
  return set.length > 0 && set.every((name) => added.includes(name)) ? undefined : table;
}

/** Whether a statement is about a table that the migration made in an earlier one. */
function isOnItsOwnTable(sql, migration) {
  const earlier = migration.slice(0, migration.indexOf(sql));
  const made = [...earlier.matchAll(CREATED)].map(([, name]) => name);
  return made.includes(sql.match(TABLE)?.[1]);
}

/** What a statement does to the release before; undefined when it only adds. */
function harmOf(sql, migration) {
  if (isOnItsOwnTable(sql, migration)) return undefined;
  const taken = TAKES_AWAY.find(([pattern]) => pattern.test(sql));
  if (taken) return taken[1];
  const column = columnRequired(sql, migration);
  if (column) return `requires \`${column}\`, which the release before may leave out`;
  const table = tableRewritten(sql, migration);
  return table && `rewrites rows of \`${table}\``;
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#5. Migrations',
  fix: 'Only add in this release; drop, rename or tighten in a later one, once nothing that may still run reads it. If the release before does work on what this leaves, say why, and what a rollback would not undo, on the line above: `// allow(breaking-migration): <why>`.',
  excusable: true,
  reads: isMigration,
  prepare: newMigrations,
  file({ path, source, facts, textOf, hit }) {
    if (!facts.has(path)) return;
    const statements = statementsOf(source);
    const migration = statements.map(textOf).join(';');
    for (const statement of statements) {
      const harm = harmOf(textOf(statement), migration);
      if (harm) hit(statement, harm);
    }
  },
};
