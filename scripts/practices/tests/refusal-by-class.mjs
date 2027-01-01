/**
 * A client is told a refusal by its code. One class stands for refusals that have
 * nothing to do with each other, a message is reworded, and a bare `toThrow()`
 * takes a mistake in the test for the refusal.
 */
import ts from 'typescript';
import { filesOf } from '../support/constants.mjs';
import { importedPaths } from '../support/imports.mjs';
import { isApi, isSpec } from '../support/paths.mjs';

/** `toThrow(SomeError)`, and `expect(caught).toBeInstanceOf(SomeError)`. */
const REFUSES = /^(toThrow(Error)?|toBeInstanceOf)$/;

/** The classes that carry a code: `const HostNotFoundError = classes.NOT_FOUND`, `extends ExceptionBase`. */
const CODED =
  /const (\w+) = classes\.|class (\w+) extends (?:AppError|ExceptionBase|\w+Exception)\b/g;

/** `throw new ArgumentInvalidException('A slug is …')`: its class, and its message where that is written in place. */
const THROWN = /throw new (\w+)\((?:\s*(['"`])(.+?)\2)?/g;

const codedClasses = (files) =>
  files.flatMap(({ text }) => [...text.matchAll(CODED)].map(([, made, own]) => made ?? own));

/** What the production files that a spec imports throw. */
function thrownBeside({ source, facts }) {
  const texts = [...new Set(importedPaths(source).values())].map((path) => facts.texts.get(path));
  return [...texts.join('\n').matchAll(THROWN)].map(([, name, , message = '']) => ({
    isCoded: facts.coded.has(name),
    message,
  }));
}

/** Whether an assertion's text or pattern is about a message: `toThrow('one emoji')`, `toThrow(/emoji/)`. */
function isAbout(message, argument) {
  if (ts.isStringLiteralLike(argument)) return message.includes(argument.text);
  if (!ts.isRegularExpressionLiteral(argument)) return false;
  const [, pattern, flags] = argument.text.match(/^\/(.*)\/(\w*)$/);
  return new RegExp(pattern, flags).test(message);
}

/** What the assertion knows the refusal by, when what is refused has a code to know it by. */
function knownBy({ expression, arguments: [argument] }, file) {
  const { coded } = file.facts;
  if (argument && ts.isIdentifier(argument)) return coded.has(argument.text) && 'its class';
  // The database, in an integration spec, and a schema refuse with errors of their own.
  if (file.path.includes('.integration.') || /\.parse\(/.test(expression.getText())) return false;
  const thrown = thrownBeside(file);
  if (!argument) return thrown.length > 0 && thrown.every(({ isCoded }) => isCoded) && 'nothing';
  return (
    thrown.some(({ isCoded, message }) => isCoded && isAbout(message, argument)) && 'its message'
  );
}

/** Whether the test reads the code as well: the class is then only said twice. */
const readsCode = (call) => /\bcode\b/.test(ts.findAncestor(call, ts.isBlock)?.getText());

function hitUncoded(call, file) {
  const { expression } = call;
  if (!ts.isPropertyAccessExpression(expression)) return;
  const isRefusal =
    REFUSES.test(expression.name.text) && !expression.expression.getText().endsWith('.not');
  if (!isRefusal || readsCode(call)) return;
  const known = knownBy(call, file);
  if (known) file.hit(expression.name, `a refusal asserted by ${known}`);
}

export default {
  rule: '.agents/rules/testing-backend.md#Assertions',
  fix: "Assert its code: `rejects.toMatchObject({ code: 'SESSIONS_062' })`, or `toThrow(expect.objectContaining({ code: … }))` as apps/api/src/sessions/modules/host-access/application/__tests__/host-preferences.policy.spec.ts does. An entity's `ArgumentInvalidException` has one too, `GENERIC.ARGUMENT_INVALID`.",
  reads: (path) => isApi(path) && isSpec(path),
  prepare(tree) {
    const files = filesOf(tree);
    return {
      coded: new Set(['AppError', ...codedClasses(files)]),
      texts: new Map(files.map(({ path, text }) => [path, text])),
    };
  },
  on: { CallExpression: hitUncoded },
};
