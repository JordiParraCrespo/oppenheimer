/**
 * A stand-in cast to its port still compiles when the port has changed, and one written out by
 * hand answers `undefined` to a call nobody planned: both let the spec pass. A port has one typed
 * fake, which has every method, takes the answers a test expects and throws from the rest. And
 * `null` cast to what is never null fakes a state that the product does not get into, or one
 * that its types deny.
 */
import ts from 'typescript';
import { inParentheses, isCast, withoutCasts } from '../support/casts.mjs';
import { fakeFor, isSupport, typedFakes } from '../support/fakes.mjs';
import { importedPaths } from '../support/imports.mjs';
import { isApi, isSpec } from '../support/paths.mjs';

/**
 * What a class is handed to work with. What it works on (`Job`, `AccessScope`) is written out in a
 * spec, and so is a `WorkspaceRepository`, which is a git one.
 */
const COLLABORATOR =
  /(Port|Resolver|Service|Factory|Gateway|Adapter|Provider|Client|Bus|Registry|Mapper|Policy|Handler|Publisher)$/;

const nameOf = (type) => (type && ts.isTypeReferenceNode(type) ? type.typeName.getText() : '');

/**
 * An object written out where it stands. One that opens with a spread only adds to another; one
 * that ends with it, `{ post: vi.fn(), ...overrides }`, is written out and lets a test differ.
 */
const isWrittenOut = (node) =>
  ts.isObjectLiteralExpression(node) &&
  !(node.properties[0] && ts.isSpreadAssignment(node.properties[0]));

const hasMethods = ({ properties }) =>
  properties.some(
    (property) =>
      ts.isMethodDeclaration(property) ||
      /^(async )?\(|^vi\.fn\(/.test(property.initializer?.getText()),
  );

/** Answers the types a class's constructor takes, read from the file the class is in. */
function constructorReader(tree, parse) {
  const known = new Map();
  return (path, name) => {
    const key = `${path}#${name}`;
    if (!known.has(key)) {
      const { statements } = parse(path, tree.read(path) ?? '');
      const declared = statements.find(
        (each) => ts.isClassDeclaration(each) && each.name?.text === name,
      );
      const takes = declared?.members.find(ts.isConstructorDeclaration)?.parameters ?? [];
      known.set(
        key,
        takes.map(({ type }) => nameOf(type)),
      );
    }
    return known.get(key);
  };
}

/** The types the arguments of `new Handler(…)` are taken for, when the class is one of ours. */
function typesTakenBy({ expression }, { source, facts }) {
  const name = expression.getText();
  const path = importedPaths(source).get(name);
  return path ? facts.parametersOf(path, name) : [];
}

/** What a function answers: an arrow's body, or its first `return`. */
function answerOf({ body }) {
  if (!body || !ts.isBlock(body)) return body && inParentheses(body);
  return body.statements.find(ts.isReturnStatement)?.expression;
}

/** The value a name was declared with, in the nearest block around its use that declares it. */
function declaredValueOf(node) {
  if (!ts.isIdentifier(node)) return node;
  for (let scope = node.parent; scope; scope = scope.parent) {
    if (scope.parameters?.some(({ name }) => name.getText() === node.text)) return node;
    const declared = (scope.statements ?? [])
      .flatMap((statement) => statement.declarationList?.declarations ?? [])
      .find(({ name }) => name.getText() === node.text);
    if (declared) return declared.initializer ?? node;
  }
  return node;
}

/** The type a name was declared with, in the nearest block around its use that declares it. */
function declaredTypeOf(name) {
  for (let scope = name.parent; scope; scope = scope.parent) {
    const declared = (scope.statements ?? [])
      .flatMap((statement) => statement.declarationList?.declarations ?? [])
      .find((each) => each.name.getText() === name.text);
    if (declared) return nameOf(declared.type);
  }
  return '';
}

/** `owners = { … }`, as a `beforeEach` fills what the block around it declares. */
const isFilled = (node) =>
  ts.isBinaryExpression(node) &&
  node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
  ts.isIdentifier(node.left);

/** The objects a file writes out where a port is expected, each with the name of its type. */
function writtenOutIn(file) {
  const objects = new Map();

  function look(object, type) {
    if (!object || !isWrittenOut(object)) return;
    const isFaked = file.facts.fakes.has(type) && hasMethods(object);
    if (type.endsWith('Port') || isFaked) objects.set(object, type);
  }

  function lookAtArguments(node) {
    typesTakenBy(node, file).forEach((type, index) => {
      const argument = node.arguments?.[index];
      if (!argument) return;
      const isForced = isCast(argument) && /^(never|any)$/.test(argument.type.getText());
      const object = declaredValueOf(isForced ? withoutCasts(argument) : argument);
      if (isForced && COLLABORATOR.test(type) && isWrittenOut(object)) objects.set(object, type);
      else look(object, type);
    });
  }

  (function walk(node) {
    if (ts.isVariableDeclaration(node)) look(node.initializer, nameOf(node.type));
    if (isFilled(node)) look(node.right, declaredTypeOf(node.left));
    if (ts.isSatisfiesExpression(node)) look(node.expression, nameOf(node.type));
    if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node)) {
      look(answerOf(node), nameOf(node.type));
    }
    if (ts.isNewExpression(node)) lookAtArguments(node);
    ts.forEachChild(node, walk);
  })(file.source);
  return objects;
}

/** `keysFake({ … })`, or `keysFake(keys)` for one declared above: what a typed fake is to answer. */
function isAnswerOfFake(node, text) {
  const { parent } = node;
  if (isCast(parent) || ts.isSatisfiesExpression(parent)) return isAnswerOfFake(parent, text);
  if (ts.isVariableDeclaration(parent)) {
    return new RegExp(`Fake\\(\\s*${parent.name.getText()}\\b`).test(text);
  }
  return ts.isCallExpression(parent) && parent.expression.getText().endsWith('Fake');
}

function insteadOf(type, fakes) {
  const fake = fakeFor(type, fakes);
  return fake ? `use ${fake}` : 'it has no typed fake yet, so build the real one or add a fake';
}

/** `x as Partial<T> as T`: the type is named twice, and what is missing from `x` still goes unsaid. */
function isThroughPart(cast) {
  const { type } = inParentheses(cast.expression);
  const parts = type?.typeArguments ?? [];
  return parts.some((part) => part.getText() === cast.type.getText());
}

/**
 * `{ get } as unknown as ApiClient`: the compiler refused the object for what it lacks, and was
 * overruled. A value that is wrong on purpose, `'later' as unknown as Date`, is no object written
 * out, and who reaches for a private member, `redis as unknown as { scripts: … }`, writes its type
 * in place.
 */
const isForced = (cast) =>
  nameOf(cast.type) !== '' &&
  isCast(inParentheses(cast.expression)) &&
  ts.isObjectLiteralExpression(withoutCasts(declaredValueOf(withoutCasts(cast))));

/** `slugOf(null as unknown as string)`: a value the compiler said that nobody hands it. */
const isMissingForced = (cast) =>
  isCast(inParentheses(cast.expression)) && /^(null|undefined)$/.test(withoutCasts(cast).getText());

function castHit(cast, file) {
  if (isCast(cast.parent)) return;
  const { fakes } = file.facts;
  const type = nameOf(cast.type);
  const isStandIn =
    ts.isObjectLiteralExpression(withoutCasts(cast)) || isCast(inParentheses(cast.expression));
  const isPort = isApi(file.path) && (COLLABORATOR.test(type) || fakes.has(type));
  if (isStandIn && isPort) {
    if (isAnswerOfFake(cast, file.text)) return;
    file.hit(cast, `a stand-in cast to \`${type}\`: ${insteadOf(type, fakes)}`);
  } else if (isMissingForced(cast)) {
    file.hit(
      cast,
      `\`${withoutCasts(cast).getText()}\` cast to \`${cast.type.getText()}\`, which it never is: build the state the way the product gets into it (load the row, call the entity's own method), or widen the parameter's type where it may be missing`,
    );
  } else if (isThroughPart(cast) || isForced(cast)) {
    file.hit(cast, `a part of \`${type}\`, cast to the whole of it`);
  }
}

export default {
  rule: '.agents/rules/testing-backend.md#Tiers',
  fix: 'Give the typed fake the answers this test expects: `userRepositoryFake({ findOneById: async () => Some(user) })`. A port without one gets it in its module, made with `fakeOf` as `apps/api/src/users/__tests__/users-ports.spec-support.ts` does. What is no port, an entity or a client, is built: `new ApiClient({ fetchImpl })`, and the app of a console spec is `kernelResolving()` of `apps/web/src/__tests__/support/kernel.ts`.',
  reads: isSpec,
  prepare: (tree, { parse }) => ({
    fakes: typedFakes(tree),
    parametersOf: constructorReader(tree, parse),
  }),
  file(file) {
    if (!isApi(file.path) || isSupport(file.path)) return;
    for (const [object, type] of writtenOutIn(file)) {
      if (isAnswerOfFake(object, file.text)) continue;
      file.hit(object, `\`${type}\` written out by hand: ${insteadOf(type, file.facts.fakes)}`);
    }
  },
  on: { AsExpression: castHit, TypeAssertionExpression: castHit },
  excusable: true,
};
