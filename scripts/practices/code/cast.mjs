/**
 * A cast ends the compiler's checking where it stands, so what it was wrong about fails far from
 * it. These are the forms with a proof to hand instead. One over a value checked just above it
 * (`value as Channel` under an `isChannel`) takes types to tell apart: the reviewer reads those.
 */
import ts from 'typescript';
import { inParentheses, isCast } from '../support/casts.mjs';
import { isProduction } from '../support/paths.mjs';

const SILENCED_COMPILER = /@ts-(ignore|expect-error|nocheck)/;
/** Biome warns on `any` too, and lets a line say why: Nest's own signatures ask for it. */
const EXPLAINED_ANY = /biome-ignore lint\/suspicious\/noExplicitAny: \S/;

const isConst = ({ type }) => type.getText() === 'const';

const isAny = (type) => type.kind === ts.SyntaxKind.AnyKeyword;

const nameOf = (type) => (ts.isTypeReferenceNode(type) ? type.typeName.getText() : null);

/** `get` for `this.config.get('redis')`. */
const methodOf = (node) =>
  ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    ? node.expression.name.text
    : null;

function functionAround(node) {
  let fn = node.parent;
  while (!ts.isFunctionLike(fn) && !ts.isSourceFile(fn)) fn = fn.parent;
  return fn;
}

/** `i18n.t(key as never)`: the catalog's keys are a union no key made at run time fits. */
const isTranslationKey = ({ parent }) =>
  ts.isCallExpression(parent) && /(^|\.)t$/.test(parent.expression.getText());

/** `Partial<X>` and `Record<string, X>` are true of `{}`; a record of known keys is not yet. */
function isTrueOfNothing(type) {
  const isOpenRecord = nameOf(type) === 'Record' && type.typeArguments[0].getText() === 'string';
  return nameOf(type) === 'Partial' || isOpenRecord;
}

/** `const out = {} as Record<Status, Row[]>`, then `out[status] = …` for each of them. */
function isFilledBelow({ parent }) {
  if (!ts.isVariableDeclaration(parent)) return false;
  return parent.getSourceFile().text.includes(`${parent.name.getText()}[`, parent.end);
}

/** What a cast claims with nothing behind it, or null. */
function claimOf(cast) {
  const { type } = cast;
  const value = inParentheses(cast.expression);
  if (isConst(cast)) return null;
  if (type.kind === ts.SyntaxKind.NeverKeyword) {
    return isTranslationKey(cast) ? null : 'a cast to `never`, which fits any type';
  }
  if (isCast(value) && !isConst(value) && !isAny(value.type)) {
    const addsToGlobal = cast.getText().includes('globalThis');
    return addsToGlobal ? null : 'a cast through another type, where the compiler refused it';
  }
  if (ts.isObjectLiteralExpression(value) && value.properties.length === 0) {
    const isTrue = isTrueOfNothing(type) || isFilledBelow(cast);
    return isTrue ? null : `\`{}\` cast to \`${type.getText()}\`, whose fields it lacks`;
  }
  if (methodOf(value) === 'get' && /config/i.test(value.expression.expression.getText())) {
    return 'a setting that may be missing: `getOrThrow` proves it';
  }
  return ts.isPropertyAccessExpression(value) ? missingValueOf(value.name.text) : null;
}

function missingValueOf(property) {
  if (property === 'organizationId') {
    return 'an organization that may be null: `requireTenant(scope)` proves it, and then no cast is needed';
  }
  return property === 'queryRunner' ? 'a query runner that may be missing' : null;
}

function castHit(cast, file) {
  const claim = claimOf(cast);
  if (claim) file.hit(cast.type, claim);
}

/** `unknown`, `Record<string, unknown>`, `{ error?: unknown }`, `Partial<X>`: whoever reads it looks. */
function leavesItOpen(type) {
  if (ts.isUnionTypeNode(type)) return type.types.every(leavesItOpen);
  if (ts.isArrayTypeNode(type)) return leavesItOpen(type.elementType);
  if (ts.isTypeLiteralNode(type)) return type.members.every((m) => m.type && leavesItOpen(m.type));
  if (nameOf(type) === 'Record') return leavesItOpen(type.typeArguments.at(-1));
  return nameOf(type) === 'Partial' || /^(unknown|any|null|undefined)$/.test(type.getText());
}

/** Out through what only passes a value on: `(await response.json().catch(() => null)) ?? {}`. */
function passedOnBy(value) {
  const { parent } = value;
  if (ts.isPropertyAccessExpression(parent) && parent.name.text === 'catch') {
    return passedOnBy(parent.parent);
  }
  const passesOn =
    ts.isParenthesizedExpression(parent) ||
    ts.isAwaitExpression(parent) ||
    ts.isConditionalExpression(parent) ||
    (ts.isBinaryExpression(parent) && ['??', '||'].includes(parent.operatorToken.getText()));
  return passesOn ? passedOnBy(parent) : value;
}

function returnTypeAround(node) {
  const { type } = functionAround(node);
  return type && nameOf(type) === 'Promise' ? type.typeArguments[0] : type;
}

/** `body as Config` anywhere in the function that keeps the JSON in `body`. */
function castsOf(name, value) {
  const casts = [];
  (function walk(node) {
    if (isCast(node) && inParentheses(node.expression).getText() === name) casts.push(node.type);
    ts.forEachChild(node, walk);
  })(functionAround(value));
  return casts;
}

/** The types JSON is taken for: where it is read, and in the casts of the `unknown` it is kept in. */
function typesTaken(json) {
  const value = passedOnBy(json);
  const { parent } = value;
  if (isCast(parent)) return [parent.type];
  if (ts.isReturnStatement(parent) || ts.isArrowFunction(parent)) {
    return [returnTypeAround(value)].filter(Boolean);
  }
  if (ts.isBinaryExpression(parent)) return castsOf(parent.left.getText(), value);
  if (!ts.isVariableDeclaration(parent) || !parent.type) return [];
  const isKeptOpen = parent.type.getText() === 'unknown';
  return isKeptOpen ? castsOf(parent.name.getText(), value) : [parent.type];
}

const isJson = (call) =>
  call.expression.getText() === 'JSON.parse' ||
  (methodOf(call) === 'json' && call.arguments.length === 0);

/** `const config = JSON.parse(text)`, `JSON.parse(text).name`: `any`, with nobody having written it. */
function isLeftAsAny(json) {
  const { parent } = passedOnBy(json);
  const isUntyped = ts.isVariableDeclaration(parent) && !parent.type;
  const isParsed = json.expression.getText() === 'JSON.parse';
  return isParsed && (isUntyped || ts.isPropertyAccessExpression(parent));
}

export default {
  rule: '.agents/rules/readable-code.md#Types',
  fix: 'Prove the type instead: read JSON as `unknown` and narrow it once, in the mapper or with a Zod schema; call the assertion that exists (`requireTenant(scope)`); or give the type the case it lacks.',
  reads: (path) => isProduction(path) && /^(apps|packages)\/.*\.tsx?$/.test(path),
  file(file) {
    file.lines.forEach((text, index) => {
      if (SILENCED_COMPILER.test(text)) file.hit(index + 1, 'the compiler told to look away');
    });
  },
  on: {
    AsExpression: castHit,
    TypeAssertionExpression: castHit,
    NonNullExpression(node, file) {
      file.hit(node, `\`${file.textOf(node)}\`, a missing value nobody ruled out`);
    },
    AnyKeyword(node, file) {
      const line = file.lineOf(node);
      const isExplained = EXPLAINED_ANY.test(file.lines.slice(Math.max(line - 2, 0), line).join());
      if (!isExplained) file.hit(node, '`any`, which ends the checking of all it touches');
    },
    CallExpression(node, file) {
      if (!isJson(node)) return;
      if (isLeftAsAny(node)) file.hit(node, 'JSON left as `any`: write `const body: unknown =`');
      for (const type of typesTaken(node).filter((taken) => !leavesItOpen(taken))) {
        file.hit(type, `JSON taken for \`${type.getText()}\` unchecked`);
      }
    },
  },
  excusable: true,
};
