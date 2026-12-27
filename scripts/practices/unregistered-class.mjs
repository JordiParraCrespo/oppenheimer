/**
 * Nest runs what a module names. A class left out breaks nothing at boot: its
 * event has no listener, its queue no worker, its route answers 404 and its
 * command fails the first time somebody sends it.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';
import { nodesUnder } from './support/statements.mjs';

const RUN_BY_NEST = /^@(CommandHandler|QueryHandler|Controller|Processor|OnEvent)\(/;

/** Every class a module names after its imports. */
function namedByModules(tree, parse) {
  const modules = tree.list('apps/api/src').filter((path) => path.endsWith('.module.ts'));
  return new Set(
    modules
      .flatMap((path) => nodesUnder(parse(path, tree.read(path) ?? ''), ts.isIdentifier))
      .filter(({ parent }) => !ts.isImportSpecifier(parent))
      .map(({ text }) => text),
  );
}

export default {
  rule: 'apps/api/ARCHITECTURE.md#Adding a new module',
  fix: 'Add the class to the lists of its module: a controller to `controllers`, a handler, a listener or a processor to `providers`.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: (tree, { parse }) => namedByModules(tree, parse),
  on: {
    ClassDeclaration(node, file) {
      const roles = nodesUnder(node, ts.isDecorator).map((d) => file.textOf(d).match(RUN_BY_NEST));
      const role = roles.find(Boolean)?.[1];
      if (role && !file.facts.has(node.name?.text)) {
        file.hit(node.name ?? node, `\`@${role}\` in a class no module names`);
      }
    },
  },
};
