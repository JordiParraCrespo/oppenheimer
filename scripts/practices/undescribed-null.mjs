/**
 * The type of a response field says that it can be null and not when, and a
 * client that has to guess draws "none" for "not known yet". This finds the ones
 * with no description, and with one that stops at what the field is.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';
import { nodesUnder } from './support/statements.mjs';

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

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix:
    'Say in its `description` when it is null: `Null until the runner has reported`, `null for a ' +
    'project, which clients name`. `The note, or null` says no more than the type does.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.dto.ts'),
  on: {
    PropertyDeclaration(node, file) {
      const field = (ts.getDecorators(node) ?? []).find(({ expression }) =>
        FIELD.test(expression.expression?.getText()),
      );
      if (!field || !canBeNull(node, field)) return;
      const name = node.name.getText();
      const [description] = nodesUnder(field, isDescription);
      if (!description) {
        file.hit(node.name, `${name} can be null and has no description`);
        return;
      }
      const words = nodesUnder(description.initializer, isText).map(({ text }) => text);
      // `description: NOTE_HELP`, which is written elsewhere.
      if (words.length === 0) return;
      const said = words.join('');
      if (NULL_WHEN.test(said) || WHEN.test(said)) return;
      file.hit(node.name, `${name} can be null and its description does not say when`);
    },
  },
};
