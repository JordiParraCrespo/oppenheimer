/**
 * A mutation writes a cached read while an older answer to that read may be on
 * its way: the answer lands last and puts the old value back. The write stands
 * once its hook cancels the read first, or asks it again, which cancels it too.
 */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';
import { calledName, nodesUnder } from '../support/statements.mjs';

const HOOKS = /^packages\/frontend\/(core|consumer)\/src\/react\//;

const DECLARES_A_MUTATION = /^(useMutation|mutation)$/;
const WRITES = /^setQuer(y|ies)Data$/;
const STOPS_A_READ = /^(cancel|invalidate|refetch|reset)Queries$/;
/** A record only just made has no read on its way. */
const MAKES_A_RECORD = /^use(Create|Start|Duplicate)/;

const KEYS = /\w+Keys\.\w+/g;
/** `goal: (id) => [...botsKeys.detail(id), 'goal']`: a key, and the one it is under. */
const KEY_UNDER = /^\s+(\w+):[^[]*\[\s*\.\.\.((\w+Keys)\.\w+)/gm;
/** An entry only the hooks write: `queryKey: botsKeys.sendings(id), queryFn: skipToken`. */
const NEVER_ASKED = /queryKey: (\w+Keys\.\w+)\([^)]*\),(?:\s*\/\/.*)*\s*queryFn: skipToken,/g;
/** A read the hook stops and does not name: a key it works out, or one another file stops for it. */
const SOME_READ = 'some read';

function readKeys(tree) {
  const texts = ['core', 'consumer']
    .flatMap((name) => tree.list(`packages/frontend/${name}/src/react/`))
    .filter(isProduction)
    .map((path) => tree.read(path) ?? '');
  const allOf = (pattern) => texts.flatMap((text) => [...text.matchAll(pattern)]);
  return {
    parents: new Map(allOf(KEY_UNDER).map(([, key, parent, keys]) => [`${keys}.${key}`, parent])),
    neverAsked: new Set(allOf(NEVER_ASKED).map(([, key]) => key)),
  };
}

const keysIn = (node) => node?.getText().match(KEYS) ?? [];
const callsIn = (node) => nodesUnder(node, ts.isCallExpression);
/** `{ queryKey: listKey }` names `listKey`, and `queryKey` only as the option it is for. */
const isOption = (node) => ts.isPropertyAssignment(node.parent) && node.parent.name === node;
/** The key a call is given, in place or by the name it has there: `const queryKey = botsKeys.list();`. */
function keyGiven(call, nodes) {
  const [argument] = call.arguments;
  const inPlace = keysIn(argument)[0];
  if (inPlace || !argument) return inPlace;
  const names = nodesUnder(argument, ts.isIdentifier)
    .filter((node) => !isOption(node))
    .map(({ text }) => text);
  return nodes
    .flatMap((node) => nodesUnder(node, ts.isVariableDeclaration))
    .filter(({ name }) => names.includes(name.getText()))
    .flatMap(({ initializer }) => keysIn(initializer))[0];
}
const isMutation = (node) => callsIn(node).some((c) => DECLARES_A_MUTATION.test(calledName(c)));
const isQueryClient = (node) => ts.isIdentifier(node) && node.text === 'queryClient';

/** The functions and constants at the top of a file, by name. */
function namedIn({ statements }) {
  const declared = statements.flatMap((statement) =>
    ts.isVariableStatement(statement) ? statement.declarationList.declarations : statement,
  );
  return new Map(declared.filter(({ name }) => name).map((node) => [node.name.text, node]));
}

/** A hook and what it leans on in its own file, however far. */
function withHelpers(node, named, reached = new Set([node])) {
  for (const { text } of nodesUnder(node, ts.isIdentifier)) {
    const helper = named.get(text);
    if (!helper || reached.has(helper)) continue;
    reached.add(helper);
    withHelpers(helper, named, reached);
  }
  return [...reached];
}

function keysStopped(nodes, named) {
  const listed = nodes
    .flatMap((node) => nodesUnder(node, ts.isPropertyAssignment))
    .filter(({ name }) => name.getText() === 'invalidates');
  const stops = (call) => {
    if (STOPS_A_READ.test(calledName(call))) return keyGiven(call, nodes) ?? SOME_READ;
    const isElsewhere = !named.has(calledName(call));
    return isElsewhere && call.arguments.some(isQueryClient) ? SOME_READ : [];
  };
  return [...listed.flatMap(keysIn), ...nodes.flatMap(callsIn).flatMap(stops)];
}

export default {
  rule: '.agents/rules/client-state.md#A late answer never wins',
  fix: 'Cancel the read before writing it (`await queryClient.cancelQueries({ queryKey })`), as `settleBot` does in packages/frontend/consumer/src/react/bots.queries.ts, or ask it again after when the answer is only part of it (`invalidateQueries`).',
  excusable: true,
  reads: (path) => isProduction(path) && HOOKS.test(path),
  prepare: readKeys,
  file(file) {
    const { parents, neverAsked } = file.facts;
    const isUnder = (key, above) =>
      key === above || (parents.has(key) && isUnder(parents.get(key), above));
    const named = namedIn(file.source);

    for (const [name, hook] of named) {
      if (!isMutation(hook)) continue;
      const nodes = withHelpers(hook, named);
      const stopped = keysStopped(nodes, named);
      const written = nodes
        .flatMap(callsIn)
        .filter((call) => WRITES.test(calledName(call)))
        .flatMap((call) => keyGiven(call, nodes) ?? []);

      for (const key of new Set(written)) {
        const isStopped = stopped.some((above) => above === SOME_READ || isUnder(key, above));
        const isNew = MAKES_A_RECORD.test(name) && isUnder(key, key.replace(/\.\w+$/, '.detail'));
        if (isStopped || isNew || neverAsked.has(key)) continue;
        file.hit(hook, `\`${name}\` writes \`${key}\` over a read that may be on its way`);
      }
    }
  },
};
