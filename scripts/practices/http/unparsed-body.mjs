/**
 * What a request brings is parsed by the class that its handler types it with: the
 * global pipe asks that class for its schema. An interface, a type or a class with
 * no schema gives it nothing to ask, so a body of any shape goes through, and no
 * test that sends a good one shows it. For headers Nest runs no pipe at all.
 */
import ts from 'typescript';
import { baseOf } from '../support/classes.mjs';
import { decoratorCalls } from '../support/decorators.mjs';
import { importedPaths, typesImportedBy } from '../support/imports.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { calledName } from '../support/statements.mjs';

/** What a parameter is handed all of, `@Body()`. `@Body('name')` or `@Body(pipe)` is a reviewer's question. */
const allOfIt = (parameter) =>
  decoratorCalls(parameter)
    .filter((call) => call.arguments.length === 0)
    .map(calledName)
    .find((name) => /^(Body|Query|Param|Headers)$/.test(name));

/** Whether `name`, as a file knows it, is a class with a schema, of its own or of the class it extends. */
function hasSchema(name, source, open) {
  const isIt = (node) => ts.isClassDeclaration(node) && node.name?.text === name;
  const base = baseOf(source.statements.find(isIt) ?? {});
  if (base && ts.isCallExpression(base)) return calledName(base) === 'createZodDto';
  if (base) return hasSchema(base.getText(), source, open);
  const path = importedPaths(source).get(name);
  return path !== undefined && hasSchema(name, open(path), open);
}

export default {
  rule: '.agents/rules/api-config.md#Validation',
  fix: 'Type it with a class that has its schema, `class UpdateProjectRequest extends createZodDto(updateProjectSchema) {}` in a `*.request.dto.ts` beside the controller, with the schema in `packages/shared`, and import that class as a value: `apps/api/src/projects/commands/update-project/`. Take a header by its name, as `apps/api/src/slack/commands/receive-slack-event/` does.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: (tree, { parse }) => ({ open: (path) => parse(path, tree.read(path) ?? '') }),
  on: {
    Parameter(node, file) {
      const from = allOfIt(node);
      if (!from) return;
      if (from === 'Headers') {
        file.hit(node, 'all the headers at once, which no pipe parses');
        return;
      }
      const said = node.type ? file.textOf(node.type) : 'nothing';
      if (typesImportedBy(file.source).has(said)) {
        file.hit(node, `\`${said}\` is imported as a type, and the pipe is left without its class`);
      } else if (!hasSchema(said, file.source, file.facts.open)) {
        file.hit(
          node,
          `typed with \`${said}\`, which is no class with a schema, so nothing parses it`,
        );
      }
    },
  },
};
