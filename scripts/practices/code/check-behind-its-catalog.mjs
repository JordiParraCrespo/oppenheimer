/**
 * A catalog that this branch adds a value to, and an entity's CHECK that still types the values from
 * before: the request's schema takes the new one and the database refuses the row. Nothing else says
 * so. The list no longer equals the catalog, so `repeated-set` takes it for a set of its own, and
 * the schema spec compares a CHECK with its migration, and those two agree.
 */
import ts from 'typescript';
import { listsInCheck, originalOf, readCatalogs, wholeInside } from '../support/catalogs.mjs';
import { isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

const idOf = ({ path, name }) => `${path} ${name}`;

/** The lists of an entity's CHECKs, each with the catalog that it was a copy of before the branch. */
function copiesIn(path, source, before) {
  const copies = [];
  for (const node of nodesUnder(source, ts.isDecorator)) {
    for (const { column, members } of listsInCheck(node)) {
      const catalog =
        originalOf(before, { path, node, members, names: [column] }) ??
        wholeInside(before, path, members);
      if (catalog) copies.push({ path, members, catalog });
    }
  }
  return copies;
}

/** The CHECKs that lack a value, by the catalog that has it. */
function checksBehind(tree, { parse }) {
  const before = readCatalogs(tree.treeBefore());
  const now = new Map(readCatalogs(tree).catalogs.map((catalog) => [idOf(catalog), catalog]));
  const behind = tree
    .list('apps/api/src/')
    .filter((path) => path.endsWith('.orm-entity.ts'))
    .flatMap((path) => copiesIn(path, parse(path, tree.read(path)), before))
    .map(({ path, members, catalog }) => {
      const values = now.get(idOf(catalog))?.members ?? [];
      return { path, id: idOf(catalog), lacks: values.filter((value) => !members.includes(value)) };
    })
    .filter(({ lacks }) => lacks.length > 0);
  return Map.groupBy(behind, ({ id }) => id);
}

export default {
  rule: '.agents/rules/readable-code.md#Closed sets',
  fix:
    'Build the CHECK of the entity named on the line from the catalog, as ' +
    'apps/api/src/pull-requests/database/ci-finding.orm-entity.ts does, and write the migration ' +
    'that lets the column hold the new value.',
  excusable: true,
  reads: isProduction,
  prepare: checksBehind,
  on: {
    VariableDeclaration(node, file) {
      const id = idOf({ path: file.path, name: node.name.getText() });
      for (const { path, lacks } of file.facts.get(id) ?? []) {
        file.hit(node, `${lacks.join(', ')} added, and a CHECK of ${path} refuses it`);
      }
    },
  },
};
