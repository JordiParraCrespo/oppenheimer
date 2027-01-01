/**
 * All that a client learns of a route is what the route says of itself. So it has the decorators
 * that the generated client is made from, it leaves its name to its class, and one that changes
 * something says what it refuses: in a `description` that says more than the summary, or in a
 * problem response.
 */
import { wordsIn } from '../support/constants.mjs';
import { ANSWER, decoratorsOf, optionOf } from '../support/decorators.mjs';
import { isApi, isProduction } from '../support/paths.mjs';

const CHANGES = ['Post', 'Put', 'Patch', 'Delete'];
const VERBS = ['Get', 'Head', 'Options', 'Sse', 'All', 'RequestMapping', ...CHANGES];

/** What keeps a route out of the reference, and so out of the generated client. */
const LEFT_OUT = /^ApiExclude(Endpoint|Controller)$/;

/** A summary may say it by itself: `Delete a segment no rule targets, refused otherwise`. */
const REFUSAL = /\b(refus\w*|only|unless|must|cannot|while)\b/i;

/** Words that make a sentence longer and say nothing. */
const FILLERS = new Set(
  wordsIn(
    'a an the this that it its is are be will by for from in of on to with and or route endpoint',
  ),
);

/** The decorators a route lacks, on itself and on its class. */
function missingFrom(own, shared) {
  const names = [...own.keys(), ...shared.keys()];
  if (names.some((name) => LEFT_OUT.test(name))) return [];
  const missing = ['ApiOperation', 'ApiTags'].filter((name) => !names.includes(name));
  return names.some((name) => ANSWER.test(name)) ? missing : [...missing, 'ApiResponse'];
}

function saysWhatItRefuses(operation) {
  const summary = optionOf(operation, 'summary') ?? '';
  const known = new Set([...FILLERS, ...wordsIn(summary)]);
  const description = wordsIn(optionOf(operation, 'description') ?? '');
  return REFUSAL.test(summary) || description.some((word) => !known.has(word));
}

/** Where a route is described: its controller, and a decorator of ours. */
const DESCRIBES_A_ROUTE = /\.(controller|decorator)\.ts$/;

/** An `operationId` in the decorator, or in a constant that the decorator is handed. */
function hitOwnId(node, file) {
  if (node.name.getText() === 'operationId' && DESCRIBES_A_ROUTE.test(file.path))
    file.hit(node, 'an `operationId` of its own');
}

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix:
    'Give `@ApiOperation` a `description` of what the route refuses and what it leaves as it was, ' +
    'as apps/api/src/feature-flags/commands/delete-flag-segment/delete-flag-segment.http.controller.ts does. ' +
    'That route has the three decorators that every route needs too, `@ApiTags` on its class. ' +
    'Take an `operationId` out: `apps/api/src/openapi-document.ts` names the route after its class.',
  reads: (path) => isApi(path) && isProduction(path),
  on: {
    PropertyAssignment: hitOwnId,
    ShorthandPropertyAssignment: hitOwnId,
    MethodDeclaration(node, file) {
      const decorators = decoratorsOf(node);
      if (!VERBS.some((verb) => decorators.has(verb))) return;
      for (const name of missingFrom(decorators, decoratorsOf(node.parent))) {
        file.hit(node.name, `a route with no \`@${name}\``);
      }
      const operation = decorators.get('ApiOperation');
      if (!operation) return;
      // A POST that only reads is a query, and lives with them.
      const isChange =
        CHANGES.some((verb) => decorators.has(verb)) && !file.path.includes('/queries/');
      if (!isChange || decorators.has('ApiProblemResponse') || saysWhatItRefuses(operation)) return;
      file.hit(operation, `${optionOf(operation, 'summary')} does not say what it refuses`);
    },
  },
};
