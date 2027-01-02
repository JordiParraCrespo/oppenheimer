/**
 * Postgres answers `"id" IN (SELECT "id" … LIMIT 5000)` by reading the whole table
 * and hashing it against the batch, however good the index that found the batch.
 * A sweep that has to stay cheap while its table grows then pays for the table
 * each time. A batch picked by `ctid` touches its own rows alone.
 *
 * A limit that the statement works out, or a small number, is no batch, and rows
 * locked to be worked on are a claim: both take a few, which the key finds.
 */
import ts from 'typescript';
import { isMigration } from '../support/migrations.mjs';
import { isBackend, isProduction } from '../support/paths.mjs';

/** SQL, or a query builder that is handed the condition. */
const WRITES = /\bDELETE\s+FROM\b|\bUPDATE\b[^;]*\bSET\b|\.(delete|update)\(/i;

/** `IN (SELECT …`, and `old AS (SELECT …`, which a later one may read. A `NOT IN` lists what stays. */
const QUERY = /(?:(?<!\bNOT\s+)\bIN|"?(\w+)"?\s+AS(?:\s+MATERIALIZED)?)\s*(?=\(\s*SELECT\b)/gi;

/** `LIMIT $2`, `LIMIT :batch`, `LIMIT ${BATCH}`, `LIMIT 5000`. */
const BATCH = /\bLIMIT\s+(?:[$:]|\d[\d_]{3})/i;
const LOCKED = /\bFOR\s+(?:NO\s+KEY\s+)?UPDATE\b/i;

/** What stands in the parentheses that open at `start`, without what is in others inside them. */
function insideOf(sql, start) {
  let depth = 0;
  let inside = '';
  for (const char of sql.slice(start)) {
    if (char === ')') depth -= 1;
    if (depth === 0 && inside) break;
    if (depth === 1) inside += char;
    if (char === '(') depth += 1;
  }
  return inside;
}

/** Whether a statement goes by a list of the rows that a query with a limit picked. */
function picksByList(sql) {
  const queries = [...sql.matchAll(QUERY)].map((match) => ({
    name: match[1],
    text: insideOf(sql, match.index + match[0].length),
  }));
  const lists = queries.filter(({ name }) => name === undefined);
  const batches = queries.filter(({ text }) => BATCH.test(text) && !LOCKED.test(text));
  const isListed = ({ name }) =>
    name === undefined ||
    lists.some(({ text }) => new RegExp(`\\bFROM\\s+"?${name}\\b`, 'i').test(text));
  return batches.some(isListed);
}

function hitText(node, { textOf, hit }) {
  if (!picksByList(textOf(node))) return;
  const around = ts.findAncestor(node, (at) => ts.isStatement(at) || ts.isClassElement(at));
  if (!WRITES.test(textOf(around))) return;
  hit(node, 'picks a batch with `IN (SELECT … LIMIT …)`, which reads the whole table');
}

export default {
  rule: '.agents/rules/database-design.md#Migrations',
  fix: 'Pick the rows by `ctid`, `WHERE ctid = ANY (ARRAY(SELECT ctid FROM … LIMIT $2))`, as `apps/api/src/inbound-events/database/inbound-event.repository.ts` does. Where the batch is of another table, `"taskId" = ANY (ARRAY(SELECT "id" …))` goes by the index as well.',
  reads: (path) => (isBackend(path) && isProduction(path)) || isMigration(path),
  on: {
    StringLiteral: hitText,
    NoSubstitutionTemplateLiteral: hitText,
    TemplateExpression: hitText,
  },
};
