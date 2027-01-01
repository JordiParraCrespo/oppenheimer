/**
 * Two facts of a record read in one condition (`host.online && !host.onHold`) decide something about
 * it. A second file with the same condition is a copy of that decision: the next fact is added to
 * one of them.
 */
import ts from 'typescript';
import { inParentheses } from '../support/casts.mjs';
import { filesOf } from '../support/constants.mjs';
import { isClient, isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

/** The records: the entities of the packages every client reads them from. */
const ENTITY = /^packages\/frontend\/(consumer|core)\/src\/.*\.entity\.ts$/;

/** `host.online && !host.`: one name on both sides. Parsing every file to find these would take a second. */
const READS_TWICE = /\b(\w+)\??\.\w[^;]{0,200}?(&&|\|\|)\s*[!(]*\1\??\./;

const { AmpersandAmpersandToken: AND, BarBarToken: OR } = ts.SyntaxKind;
const isJoined = (node, joints = [AND, OR]) =>
  ts.isBinaryExpression(node) && joints.includes(node.operatorToken.kind);

/** `a`, `b` and `c` of `a && (b && c)`. */
function partsOf(node, joint) {
  const inner = inParentheses(node);
  if (!isJoined(inner, [joint])) return [inner];
  return [...partsOf(inner.left, joint), ...partsOf(inner.right, joint)];
}

/** What a class declares: its fields, those its constructor takes, its getters and its methods. */
function membersOf({ members }) {
  const taken = members.filter(ts.isConstructorDeclaration).flatMap(({ parameters }) => parameters);
  return new Set([...members, ...taken].map(({ name }) => name?.getText()));
}

/** The first member a condition reads of a variable, `online` of `host`, and the condition without its name. */
function readIn(condition) {
  const [read] = nodesUnder(
    condition,
    (node) => ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression),
  );
  if (!read) return [];
  const variable = read.expression.text;
  const named = new RegExp(`\\b${variable}\\??\\.`, 'g');
  const text = condition.getText().replace(named, '').replace(/\s+/g, ' ');
  return [{ variable, member: read.name.text, text }];
}

/** What a joined condition decides about each record, in the same words whatever order it is written in. */
function decisionsIn(node, entities) {
  const { kind } = node.operatorToken;
  if (isJoined(node.parent, [kind])) return [];
  const read = Map.groupBy(partsOf(node, kind).flatMap(readIn), ({ variable }) => variable);
  return [...read.values()]
    .filter((facts) => new Set(facts.map(({ member }) => member)).size > 1)
    .filter((facts) => entities.some((entity) => facts.every(({ member }) => entity.has(member))))
    .map((facts) => [...new Set(facts.map(({ text }) => text))].sort())
    .map((texts) => texts.join(` ${node.operatorToken.getText()} `));
}

export default {
  rule: '.agents/rules/frontend-architecture.md#Placement: four questions, in order',
  fix: 'Give the entity a getter that answers it, as `needsToken` does in `packages/frontend/consumer/src/modules/telegram/telegram-account.entity.ts`, and read that in both files.',
  reads: (path) => isClient(path) && isProduction(path),
  prepare(tree, { parse }) {
    const files = filesOf(tree).filter(({ path }) => isClient(path));
    const entities = files
      .filter(({ path }) => ENTITY.test(path))
      .flatMap(({ path, text }) => parse(path, text).statements.filter(ts.isClassDeclaration))
      .map(membersOf);
    const decisions = files
      .filter(({ text }) => READS_TWICE.test(text))
      .flatMap(({ path, text }) =>
        nodesUnder(parse(path, text), (node) => isJoined(node))
          .flatMap((node) => decisionsIn(node, entities))
          .map((decision) => ({ path, decision })),
      );
    return { entities, places: Map.groupBy(decisions, ({ decision }) => decision) };
  },
  on: {
    BinaryExpression(node, file) {
      if (!isJoined(node)) return;
      const { entities, places } = file.facts;
      for (const decision of decisionsIn(node, entities)) {
        const other = places.get(decision)?.find(({ path }) => path !== file.path);
        if (other) file.hit(node, `\`${decision}\`, also in ${other.path}`);
      }
    },
  },
};
