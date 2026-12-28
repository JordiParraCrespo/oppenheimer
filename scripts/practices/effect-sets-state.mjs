/**
 * State that an effect sets as it runs was known while the component rendered, or
 * in the event that changed it. Set there, the screen is drawn twice, and shows the
 * old answer in between. A read that an effect asks for goes out again whenever
 * something it follows changes, and no query holds its answer.
 *
 * What a listener, a timer or a promise sets later is what an effect is for, and so
 * is state that it sets after an `await`. A read is a hit there too.
 */
import ts from 'typescript';
import { isClient, isProduction } from './support/paths.mjs';
import { calledName, meaningsOf, namesIn, nodesUnder } from './support/statements.mjs';

const EFFECT = /^use(Layout|Insertion)?Effect$/;
const KEEPS_STATE = /^use(State|Reducer)$/;
const READS = /^(fetch|refetch|fetchQuery|ensureQueryData|prefetchQuery)$/;

const isCall = (node) => node !== undefined && ts.isCallExpression(node);

/** The function of `(async () => { … })()`, which runs where it is written. */
const runThere = ({ expression: callee }) =>
  ts.isParenthesizedExpression(callee) && ts.isFunctionLike(callee.expression)
    ? [callee.expression]
    : [];

/** The calls that a function makes itself, and which of them come after an `await`. Those of a callback in it are not its own. */
function callsOf({ body }, isPastAwait = false) {
  const calls = [];
  const awaits = [];
  (function walk(node) {
    if (ts.isFunctionLike(node)) return;
    if (isCall(node)) calls.push(node);
    if (ts.isAwaitExpression(node)) awaits.push(node);
    if (ts.isForOfStatement(node) && node.awaitModifier) awaits.push(node.expression);
    ts.forEachChild(node, walk);
  })(body);
  const [first] = awaits;
  return calls.flatMap((call) => {
    const isLater = isPastAwait || (first !== undefined && call.end > first.end);
    return [{ call, isLater }, ...runThere(call).flatMap((own) => callsOf(own, isLater))];
  });
}

/** Whether it is `setUrl` of `const [url, setUrl] = useState()` that is called. */
const setsState = (call, names) =>
  meaningsOf(call.expression.text, call, names).some(
    ({ name, initializer }) =>
      isCall(initializer) &&
      KEEPS_STATE.test(calledName(initializer)) &&
      name.elements[1]?.name.getText() === call.expression.text,
  );

export default {
  rule: '.agents/rules/frontend-architecture.md#Render rules',
  fix: 'Work it out while it renders, start the component over with a `key`, or set it in the handler that changed it. What comes from outside React is read with `useSyncExternalStore`, as `apps/web/src/features/bots/hooks/use-usage-card.ts` does, or set in the callback that hears of it. Data is read by a query.',
  excusable: true,
  reads: (path) => isClient(path) && isProduction(path),
  file({ source, hit }) {
    const names = namesIn(source);
    const effects = nodesUnder(source, (node) => isCall(node) && EFFECT.test(calledName(node)))
      .flatMap(({ arguments: [effect] }) => effect)
      .filter(ts.isFunctionLike);
    for (const { call, isLater } of effects.flatMap((effect) => callsOf(effect))) {
      if ((!isLater && setsState(call, names)) || READS.test(calledName(call)))
        hit(call, `\`${calledName(call)}(…)\` as the effect runs`);
    }
  },
};
