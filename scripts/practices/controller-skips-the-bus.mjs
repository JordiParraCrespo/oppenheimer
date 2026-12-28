/**
 * What a controller asks for itself belongs to its route alone: a bot’s tool, a
 * job and the next route each ask again, and no spec of a handler sees it.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';

/** The buses, and what builds the answer: a mapper, or a factory that also knows who reads it. */
const HANDED_TO_EACH = ['CommandBus', 'QueryBus', 'Mapper', 'ResponseFactory'];

function hitWhatElse(member, file) {
  const type = file.textOf(member.type ?? member.name);
  if (HANDED_TO_EACH.some((name) => type.endsWith(name))) return;
  file.hit(member, `a controller that is handed \`${type}\``);
}

/** `@Inject(CACHE) private readonly cache: CachePort;`, with no constructor. */
const isInjected = (node, file) =>
  (ts.getDecorators(node) ?? []).some((each) => file.textOf(each).startsWith('@Inject'));

export default {
  rule: '.agents/rules/api-config.md#Controllers',
  fix: 'Move the call into the handler of the command or query: it is handed the port, the cache, the policy or the setting, and answers what the mapper needs. A controller is handed the buses and what builds its answer, a mapper or a `*ResponseFactory`, as `projects/queries/find-project/find-project.http.controller.ts` is.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.http.controller.ts'),
  on: {
    Constructor({ parameters }, file) {
      for (const parameter of parameters) hitWhatElse(parameter, file);
    },
    PropertyDeclaration(node, file) {
      if (isInjected(node, file)) hitWhatElse(node, file);
    },
  },
};
