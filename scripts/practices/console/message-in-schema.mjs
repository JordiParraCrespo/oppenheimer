/**
 * A message typed into a schema that the API and the clients share. Zod asks no
 * error map about a check that brings its own, so its English stands in every
 * language, and a key written in its place stands there as a key.
 */
import ts from 'typescript';
import { SHARED } from '../support/constants.mjs';
import { isProduction } from '../support/paths.mjs';
import { calledName, methodCallsIn } from '../support/statements.mjs';

/** Where Zod takes a message: alone, as in `z.email('…')`, or behind a value, as in `.max(80, '…')`. */
const ALONE =
  /^(string|number|boolean|date|datetime|time|email|url|uuid|emoji|base64|jwt|(ip|cidr)v[46]|int|positive|negative|nonnegative|nonpositive|nonempty|addIssue)$/;
const AFTER_A_VALUE =
  /^(min|max|length|gte?|lte?|multipleOf|regex|startsWith|endsWith|includes|refine|custom|enum|literal|array|object|union|discriminatedUnion)$/;

const MESSAGE = /^(message|error|required_error|invalid_type_error)$/;
/** `const NOT_A_ZONE = 'not a time zone';` holds a message as well. */
const TEXT = /^(?:export )?const (\w+) =\s+['"`]/gm;

function argumentsWithAMessage(call) {
  const name = calledName(call);
  const isIssue = /\bissues\.push$/.test(call.expression.getText());
  if (ALONE.test(name) || isIssue) return [...call.arguments];
  return AFTER_A_VALUE.test(name) ? call.arguments.slice(1) : [];
}

/** The text itself, or what the options of a check say for one. */
function messagesIn(argument) {
  if (!ts.isObjectLiteralExpression(argument)) return [argument];
  return argument.properties
    .filter((property) => ts.isPropertyAssignment(property) && MESSAGE.test(property.name.text))
    .map(({ initializer }) => initializer);
}

export default {
  rule: '.agents/rules/forms.md#Schemas must not carry their own messages',
  fix: "State the constraint alone: `createZodErrorMap` words it in the reader's language. A `refine` or an `addIssue` names one of its keys, `params: { i18nKey: 'validation.invalid' }`, as packages/shared/src/schemas/session-share.schema.ts does.",
  reads: (path) => isProduction(path) && path.startsWith(`${SHARED}src/`),
  file({ text, source, hit }) {
    const texts = [...text.matchAll(TEXT)].map(([, name]) => name);
    const isTyped = (node) =>
      ts.isStringLiteralLike(node) ||
      ts.isTemplateExpression(node) ||
      ts.isArrowFunction(node) ||
      (ts.isIdentifier(node) && texts.includes(node.text));
    for (const call of methodCallsIn(source)) {
      const messages = argumentsWithAMessage(call).flatMap(messagesIn).filter(isTyped);
      for (const message of messages) hit(message, `the message ${message.getText()}`);
    }
  },
};
