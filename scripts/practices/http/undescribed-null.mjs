/**
 * The type of a response field says that it can be null and not when, and a
 * client that has to guess draws "none" for "not known yet". This finds the ones
 * with no description, and with one that stops at what the field is, in the Zod
 * contracts and in the decorated classes that are not one yet.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

const CONTRACT = /^packages\/api-contracts\/src\/.*\.response\.schema\.ts$/;
const FIELD = /^Api(Response)?Property(Optional)?$/;

/** `null until it ends`, `null for a project`, `otherwise null`; not `or null.`, which the type says already. */
const NULL_WHEN = /\bnull[`'"]?:? \(?[a-z]|\b(otherwise|else|when) `?null\b/i;
/** Or when there is one: `The branch, once it has one`, `Set while it is paused`. */
const WHEN = /, (when|once|while|until|unless|if|for) |^(Set|Only|For|While) /;

const isText = (node) => ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node);
const isDescription = (node) => ts.isPropertyAssignment(node) && node.name.text === 'description';

function canBeNull(property, field) {
  const isNullable = /\bnullable(Enum\(|: true)/.test(field.getText());
  return isNullable || /\bnull\b/.test(property.type?.getText());
}

/** The calls of `z.string().nullable().meta({ … })`, the last one first. */
function callsOf(expression) {
  const calls = [];
  let call = expression;
  while (ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)) {
    calls.push({ name: call.expression.name.text, args: call.arguments });
    call = call.expression.expression;
  }
  return calls;
}

function checkDescription(file, name, description) {
  const field = name.getText();
  if (!description) {
    file.hit(name, `${field} can be null and has no description`);
    return;
  }
  const words = nodesUnder(description.initializer, isText).map(({ text }) => text);
  // `description: NOTE_HELP`, which is written elsewhere.
  if (words.length === 0) return;
  const said = words.join('');
  if (NULL_WHEN.test(said) || WHEN.test(said)) return;
  file.hit(name, `${field} can be null and its description does not say when`);
}

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix:
    'Say in its `description` when it is null: `Null until the runner has reported`, `null for a ' +
    'project, which clients name`. `The note, or null` says no more than the type does.',
  reads: (path) =>
    CONTRACT.test(path) || (isApi(path) && isProduction(path) && path.endsWith('.dto.ts')),
  on: {
    PropertyAssignment(node, file) {
      if (!CONTRACT.test(file.path)) return;
      const calls = callsOf(node.initializer);
      if (!calls.some(({ name }) => name === 'nullable' || name === 'nullish')) return;
      const [description] = calls
        .filter(({ name }) => name === 'meta')
        .flatMap(({ args }) => args[0]?.properties ?? [])
        .filter(isDescription);
      checkDescription(file, node.name, description);
    },
    PropertyDeclaration(node, file) {
      const field = (ts.getDecorators(node) ?? []).find(({ expression }) =>
        FIELD.test(expression.expression?.getText()),
      );
      if (!field || !canBeNull(node, field)) return;
      const [description] = nodesUnder(field, isDescription);
      checkDescription(file, node.name, description);
    },
  },
};
