/**
 * Postgres reads an index over an expression only for a query that says the same
 * expression. When one of the two changes, the query still answers, from a scan
 * of the whole table.
 */
import { moduleOf } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { filesOf } from '../support/constants.mjs';
import { isMigration, statementsOf } from '../support/migrations.mjs';
import { ownersOf } from '../support/tables.mjs';

/** A unique one is there to refuse a second row, whatever the queries say. */
const INDEX = /\bcreate index (?:if not exists )?(\w+) on (\w+)(?: using \w+)?(\(.*)/;

/** SQL without what may differ in the same expression: spaces, quotes, the table's name, `(x)::text`. */
const bare = (sql) =>
  sql
    .replace(/\s+/g, ' ')
    .replace(/"|\$\{\w+\}\./g, '')
    .replace(/\b[a-z]\w*\.(?=[a-z])/gi, '')
    .replace(/ ?([(),|:]) ?/g, '$1')
    .replace(/\((\w+)\)(?=::)/g, '$1')
    .toLowerCase();

/** What the first parentheses of a text hold, split at their own commas. */
function keysOf(list) {
  const keys = [''];
  let depth = 0;
  for (const char of list) {
    if (char === ')') depth -= 1;
    if (depth === 1 && char === ',') keys.push('');
    else if (depth > 0) keys.push(keys.pop() + char);
    if (char === '(') depth += 1;
    if (depth === 0) break;
  }
  return keys;
}

/** The expressions among an index's keys, without the parentheses around one and what follows them. */
const expressionsIn = (list) =>
  keysOf(list)
    .filter((key) => key.includes('('))
    .map((key) => key.slice(0, key.lastIndexOf(')') + 1).replace(/^\((.*)\)$/, '$1'));

/**
 * Answers whether the module that owns a table says an expression. Its entity only describes the
 * index, and a table no module declares is a package's, which has queries of its own.
 */
function queryReader(tree) {
  const owners = ownersOf(tree);
  const read = new Map();
  const queriesOf = (module) =>
    filesOf(tree)
      .filter(({ path }) => moduleOf(path) === module)
      .filter(({ path }) => !path.endsWith('.orm-entity.ts'))
      .map(({ text }) => bare(text));
  return (table, expression) => {
    const module = owners.get(table);
    if (!module) return true;
    if (!read.has(module)) read.set(module, queriesOf(module));
    return read.get(module).some((query) => query.includes(expression));
  };
}

/** Answers whether some migration takes an index away again. */
const dropReader = (tree, parse) => (index) =>
  tree
    .list('apps/api/src/')
    .filter(isMigration)
    .map((path) => ({ path, text: tree.read(path) ?? '' }))
    .filter(({ text }) => /DROP INDEX/i.test(text) && text.toLowerCase().includes(index))
    .flatMap(({ path, text }) => statementsOf(parse(path, text)))
    .some((sql) => bare(sql.getText()).match(/\bdrop index (?:if exists )?(\w+)/)?.[1] === index);

export default {
  rule: '.agents/rules/database-design.md#Indexes',
  fix: 'Write the expression of the index in the query, word for word, as `apps/api/src/bots-chat/database/bot-message.repository.ts` does with `to_tsvector`; when the query is the one that is right, a new migration replaces the index. When a later migration renamed a column in it, say which on the line above: `// allow(unused-expression-index): <why>`.',
  excusable: true,
  reads: isMigration,
  prepare: (tree, { parse }) => ({
    isSaid: queryReader(tree),
    isDropped: dropReader(tree, parse),
  }),
  file({ source, facts, hit }) {
    for (const statement of statementsOf(source)) {
      const [, index, table, list] = bare(statement.getText()).match(INDEX) ?? [];
      if (!index) continue;
      const unsaid = expressionsIn(list).find((expression) => !facts.isSaid(table, expression));
      if (unsaid && !facts.isDropped(index)) {
        hit(statement, `no query of \`${table}\` says \`${unsaid}\``);
      }
    }
  },
};
