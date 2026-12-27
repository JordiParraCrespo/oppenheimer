/**
 * Which states count as open, live or ended is the domain's to say. Typed into a
 * query, or into the list that a query is handed, it is said twice: a state added
 * later is missed there, and no spec of the domain can see it.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';
import {
  calledName,
  meaningsOf,
  namesIn,
  nodesUnder,
  propertyOf,
  wordsOf,
} from './support/statements.mjs';

const COLUMN = '(?:status|state|outcome|kind)';
const STATE = `'[\\w-]+'`;
/** `status <> 'done'`, `"state" IN ('starting', 'open')`. One state, by its name, is no group. */
const COMPARED = `"?\\b${COLUMN}"?\\s*(?:(?:<>|!=)\\s*${STATE}|(?:NOT IN\\s*\\(\\s*${STATE}|IN\\s*\\(\\s*${STATE}\\s*,)[^)]*\\))`;
/** `('queued', 'running')`, all there is in a text: the group with a name in the repository. */
const NAMED = `(?<=^.)\\(\\s*${STATE}(?:\\s*,\\s*${STATE})+\\s*\\)(?=.$)`;
const GROUP = new RegExp(`${COMPARED}|${NAMED}`, 'gi');
/** `status IN (:...open)`, `"state" <> ALL($2)`: the name or the place of what the query is handed. */
const HANDED = new RegExp(
  `\\b${COLUMN}"?\\s*(NOT IN|IN|(?:<>|!=|=)\\s*(?:ANY|ALL))\\s*\\(\\s*(?::(?:\\.{3})?(\\w+)|\\$(\\d+))`,
  'gi',
);
const IS_COLUMN = new RegExp(`^${COLUMN}$`);

const isText = (node) =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddleOrTemplateTail(node);

/** `['queued', 'running']`. One state is a group only where the query wants all the others. */
const isGroup = (node, wantsTheOthers) =>
  ts.isArrayLiteralExpression(node) &&
  node.elements.length > (wantsTheOthers ? 0 : 1) &&
  node.elements.every(ts.isStringLiteralLike);

const holdsValue = (node) => ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node);

/** What a query is handed under a name, `{ open: … }`, or in a place, `[id, …]`. */
const valueHanded = (values, name, place) =>
  place ? values?.elements?.[place - 1] : propertyOf(values, name);

/** The groups in a value, and in what the file declares under its names: `OPEN`, `TaskRepository.OPEN`. */
function groupsIn(value, names, wantsTheOthers) {
  const named = nodesUnder(value, ts.isIdentifier).flatMap((each) =>
    meaningsOf(each.text, each, names).filter(holdsValue),
  );
  return [value, ...named].flatMap((node) =>
    nodesUnder(node, (inside) => isGroup(inside, wantsTheOthers)),
  );
}

/** `.where('status IN (:...open)', { open: ['todo', 'doing'] })`. */
function groupsHandedTo(call, names) {
  const [text, values] = call.arguments;
  if (!values) return [];
  return [...wordsOf(text, names).matchAll(HANDED)].flatMap(([, compared, name, place]) => {
    const value = valueHanded(values, name, place);
    return value ? groupsIn(value, names, /NOT|<>|!=/i.test(compared)) : [];
  });
}

/** `status: In(['queued', 'running'])`, `state: Not('done')`: a group in a finder's words. */
function groupsInFinder({ name, initializer }, names) {
  if (!IS_COLUMN.test(name.getText())) return [];
  const calls = nodesUnder(initializer, ts.isCallExpression);
  const wantsTheOthers = calls.some((call) => calledName(call) === 'Not');
  return calls.flatMap((call) => {
    const [group] = call.arguments;
    if (calledName(call) === 'Not') return ts.isStringLiteralLike(group) ? [call] : [];
    return /^(In|Any)$/.test(calledName(call)) ? groupsIn(group, names, wantsTheOthers) : [];
  });
}

/** Each group, and where it is written. */
function groupsAt(node, names) {
  if (isText(node)) return [...node.getText().matchAll(GROUP)].map(([group]) => ({ node, group }));
  const written = [
    ...(ts.isCallExpression(node) ? groupsHandedTo(node, names) : []),
    ...(ts.isPropertyAssignment(node) ? groupsInFinder(node, names) : []),
  ];
  return written.map((group) => ({ node: group, group: group.getText() }));
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Domain layer',
  fix: 'Name the group in `domain/`, beside the states, and hand it to the query, as `bot-turn.repository.ts` does with `ENDED_TURN_STATUSES`: `turn.status IN (:...ended)` in a query builder, `status = ANY($2)` in SQL, and `status <> ALL($2)` for all but those. A partial index still serves it: TypeORM names no statement, so Postgres plans each with its values.',
  excusable: true,
  /** An index in an entity takes no values: it has to spell its states out. */
  reads: (path) => isApi(path) && isProduction(path) && !path.endsWith('.orm-entity.ts'),
  file(file) {
    const names = namesIn(file.source);
    const groups = nodesUnder(file.source, () => true).flatMap((node) => groupsAt(node, names));
    // Two queries may be handed one list.
    const isFirst = ({ node }, index) =>
      isText(node) || groups.findIndex((other) => other.node === node) === index;
    for (const { node, group } of groups.filter(isFirst))
      file.hit(node, `a group of states typed into a query: ${group}`);
  },
};
