/**
 * A route that changes something refuses something too, and a client learns what
 * from its documentation. This finds the ones that say nothing of it: no
 * `description` beyond the summary's own words, and no problem response.
 */
import ts from 'typescript';
import { wordsIn } from './support/constants.mjs';
import { isApi, isProduction } from './support/paths.mjs';

const CHANGES = ['Post', 'Put', 'Patch', 'Delete'];

/** A summary may say it by itself: `Delete a segment no rule targets, refused otherwise`. */
const REFUSAL = /\b(refus\w*|only|unless|must|cannot|while)\b/i;

/** Words that make a sentence longer and say nothing. */
const FILLERS = new Set(
  wordsIn(
    'a an the this that it its is are be will by for from in of on to with and or route endpoint',
  ),
);

/** The calls that decorate a method, by the decorator's name. */
function decoratorsOf(method) {
  const calls = (ts.getDecorators(method) ?? [])
    .map(({ expression }) => expression)
    .filter(ts.isCallExpression);
  return new Map(calls.map((call) => [call.expression.getText(), call]));
}

/** What one option of `@ApiOperation({ … })` is set to, as written. */
function optionOf(operation, name) {
  const [options] = operation.arguments;
  const properties = options && ts.isObjectLiteralExpression(options) ? options.properties : [];
  return properties.find((property) => property.name?.getText() === name)?.initializer?.getText();
}

function saysWhatItRefuses(operation) {
  const summary = optionOf(operation, 'summary') ?? '';
  const known = new Set([...FILLERS, ...wordsIn(summary)]);
  const description = wordsIn(optionOf(operation, 'description') ?? '');
  return REFUSAL.test(summary) || description.some((word) => !known.has(word));
}

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix:
    'Give `@ApiOperation` a `description` of what the route refuses and what it leaves as it was, ' +
    'as apps/api/src/feature-flags/commands/delete-flag-segment/delete-flag-segment.http.controller.ts does.',
  // A POST that only reads is a query, and lives with them.
  reads: (path) => isApi(path) && isProduction(path) && !path.includes('/queries/'),
  on: {
    MethodDeclaration(node, file) {
      const decorators = decoratorsOf(node);
      const operation = decorators.get('ApiOperation');
      if (!operation || !CHANGES.some((verb) => decorators.has(verb))) return;
      if (decorators.has('ApiProblemResponse') || saysWhatItRefuses(operation)) return;
      file.hit(operation, `${optionOf(operation, 'summary')} does not say what it refuses`);
    },
  },
};
