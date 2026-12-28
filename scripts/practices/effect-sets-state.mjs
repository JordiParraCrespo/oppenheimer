/**
 * State that an effect sets as it runs was known while the component rendered, or
 * in the event that changed it. Set there, the screen is drawn twice, and shows the
 * old answer in between. A read that an effect asks for goes out again whenever
 * something it follows changes, and no query holds its answer.
 *
 * What a listener, a timer or a promise sets later is what an effect is for, and so
 * is what comes after an `await`.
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

/** The calls that a function makes as it runs. Those of a callback in it, or past its first `await`, come later. */
function callsOf({ body }) {
  const calls = [];
  const awaits = [];
  (function walk(node) {
    if (ts.isFunctionLike(node)) return;
    if (isCall(node)) calls.push(node);
    if (ts.isAwaitExpression(node)) awaits.push(node);
    ts.forEachChild(node, walk);
  })(body);
  const [wait] = awaits;
  const made = calls.filter(({ end }) => !wait || end <= wait.end);
  return [...made, ...made.flatMap(runThere).flatMap(callsOf)];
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
    for (const call of effects.flatMap(callsOf)) {
      if (setsState(call, names) || READS.test(calledName(call)))
        hit(call, `\`${calledName(call)}(…)\` as the effect runs`);
    }
  },
};
