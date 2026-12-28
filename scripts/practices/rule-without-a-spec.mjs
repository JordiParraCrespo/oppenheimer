/**
 * A rule that only an integration test runs is held by nobody: that test tries one path of many,
 * so a side of the rule can go with everything green. A unit spec reaches a rule when it names it,
 * when a file it imports does, or when a rule it reaches is made of it. A method is named with its
 * class: every other entity has a `rename` too. Whether the spec then tries every side is for
 * `tests-prove` and the reviewer.
 */
import { posix } from 'node:path';
import ts from 'typescript';
import { MODULE } from '../../packages/tsconfig/depcruise/api-modules.cjs';
import { isProduction } from './support/paths.mjs';
import { calledName, nodesUnder } from './support/statements.mjs';

const UNIT_SPEC = /(?<!\.integration|\.e2e)\.(spec|spec-support)\.tsx?$/;
/** Its unit spec fakes the database it asks, and so says nothing of the rules it calls. */
const REPOSITORY = /\/database\//;

/** A side, a limit or an expiry that no operator shows: `rows.filter(…)`, `now.add(LEAD)`. */
const CHOOSES =
  /^(filter|find|some|every|includes|slice|min|max|add|subtract|sort|toSorted|startsWith|endsWith|test)$/;

/** What gives a function a second side, or an edge. `??` only fills in a value that is missing. */
function isChoice(node) {
  if (ts.isBinaryExpression(node)) return !['=', '??'].includes(node.operatorToken.getText());
  if (ts.isCallExpression(node)) return CHOOSES.test(calledName(node));
  return ts.isIfStatement(node) || ts.isConditionalExpression(node) || ts.isSwitchStatement(node);
}

/** `export const MAX = 5`, or a `let` that holds nothing yet. */
const isConstant = (node) =>
  ts.isVariableDeclaration(node) && !(node.initializer && ts.isArrowFunction(node.initializer));

/** Where rules are, which declarations there are one, and where the specs that reach them are. */
const DOMAIN = {
  files: new RegExp(`^apps/api/src/${MODULE}/domain/.*\\.ts$`),
  isRule: (node) => !isConstant(node) && nodesUnder(node, isChoice).length > 0,
  specsIn: ['apps/api/src/'],
};
const SCHEMAS = {
  files: /^packages\/shared\/src\/.*\.ts$/,
  isRule: (node) => /\.(refine|superRefine)\(/.test(node.getText()),
  specsIn: ['apps/', 'packages/'],
};

const kindOf = (path) =>
  [DOMAIN, SCHEMAS].find(({ files }) => files.test(path) && isProduction(path));

/** The words of a text, each once. */
const namesIn = (text) => [...new Set(text.match(/[A-Za-z_$][\w$]*/g))];

/** The functions and constants of a file, and the methods of its classes; not a default export with no name. */
const declaredIn = ({ statements }) =>
  statements
    .flatMap((statement) => {
      if (ts.isVariableStatement(statement)) return statement.declarationList.declarations;
      if (ts.isFunctionDeclaration(statement)) return statement;
      const members = ts.isClassDeclaration(statement) ? statement.members : [];
      return members.filter((each) => ts.isMethodDeclaration(each) || ts.isGetAccessor(each));
    })
    .filter(({ name }) => name);

/** What a spec has to name to reach a declaration: a method, and the class it is in. */
const namesOf = ({ name, parent }) =>
  [name, parent.name].filter(Boolean).map((each) => each.getText());

const keyOf = (node) => [node.getSourceFile().fileName, ...namesOf(node)].join(' ');

/** The files a spec at `path` imports, by the paths they could have. */
const importedBy = (path, text) =>
  [...text.matchAll(/ from '(\.[^']+)'/g)].flatMap(([, from]) => {
    const file = posix.join(posix.dirname(path), from);
    return [`${file}.ts`, `${file}.tsx`];
  });

/** Where the names in a file lead: once all of `names` are said, so is what the declaration `says`. */
function stepsIn(source) {
  const classes = source.statements.filter((each) => ts.isClassDeclaration(each) && each.name);
  return [
    ...declaredIn(source).map((node) => ({
      key: keyOf(node),
      names: namesOf(node),
      says: namesIn(node.getText()),
    })),
    // Making one runs its `validate`, and what it extends is its own.
    ...classes.map(({ name, heritageClauses = [] }) => ({
      names: [name.text],
      says: ['validate', ...heritageClauses.flatMap((clause) => namesIn(clause.getText()))],
    })),
  ];
}

/** The steps that the names of one spec lead to. A set goes on through what is added to it on the way. */
function stepsFrom(names, stepsBy) {
  const taken = new Set();
  for (const name of names) {
    for (const step of stepsBy.get(name) ?? []) {
      if (taken.has(step) || !step.names.every((each) => names.has(each))) continue;
      taken.add(step);
      for (const said of step.says) names.add(said);
    }
  }
  return taken;
}

/** The declarations of one kind that some unit spec reaches, by their keys. */
function reachedOf(kind, tree, parse) {
  const paths = kind.specsIn.flatMap(tree.list);
  const stepsBy = new Map();
  for (const path of paths.filter((each) => kindOf(each) === kind)) {
    for (const step of stepsIn(parse(path, tree.read(path)))) {
      for (const name of step.names) stepsBy.set(name, [...(stepsBy.get(name) ?? []), step]);
    }
  }

  const said = new Map();
  /** The words of a file that name something of this kind: the others lead nowhere. */
  const saidIn = (path) => {
    if (!said.has(path)) {
      const words = namesIn(tree.read(path) ?? '');
      said.set(
        path,
        words.filter((word) => stepsBy.has(word)),
      );
    }
    return said.get(path);
  };
  const reached = new Set();
  for (const spec of paths.filter((path) => UNIT_SPEC.test(path))) {
    const imported = importedBy(spec, tree.read(spec)).filter(
      (path) => kindOf(path) !== kind && !REPOSITORY.test(path),
    );
    const names = new Set([spec, ...imported].flatMap(saidIn));
    for (const { key } of stepsFrom(names, stepsBy)) reached.add(key);
  }
  return reached;
}

export default {
  rule: 'AGENTS.md#Before you call it done',
  fix: 'Hand it values in a unit spec, a case on each side of every edge. Copy `apps/api/src/tasks/__tests__/task-rank.policy.spec.ts` for a rule of `domain/`, and `packages/shared/src/schemas/__tests__/voice-settings.schema.spec.ts` for a schema.',
  reads: (path) => kindOf(path) !== undefined,
  prepare: (tree, { parse }) =>
    new Map([DOMAIN, SCHEMAS].map((kind) => [kind, reachedOf(kind, tree, parse)])),
  file(file) {
    const kind = kindOf(file.path);
    for (const node of declaredIn(file.source).filter(kind.isRule)) {
      if (file.facts.get(kind).has(keyOf(node))) continue;
      file.hit(node, `no unit spec reaches \`${namesOf(node).reverse().join('.')}\``);
    }
  },
};
