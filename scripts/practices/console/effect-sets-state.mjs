/**
 * State that an effect sets as it runs was known while the component rendered, or
 * in the event that changed it. Set there, the screen is drawn twice, and shows the
 * old answer in between. A read that an effect asks for goes out again whenever
 * something it follows changes, and no query holds its answer.
 *
 * What a listener, a timer or a promise sets later is what an effect is for, and so
 * is state that it sets after an `await`. A read is a hit there too.
 *
 * The console calls no effect of its own (`scripts/checks/frontend/structure/react-effects.mjs`). There the same thing
 * is a function handed to `useOncePer` or `useSubscription` that does nothing but set
 * state. One that also opens something may set what belongs to it.
 */
import ts from 'typescript';
import { effectsBanned } from '../../checks/frontend/structure/react-effects.mjs';
import { isAssignment } from '../support/comparisons.mjs';
import { isClient, isProduction } from '../support/paths.mjs';
import { calledName, meaningsOf, namesIn, nodesUnder } from '../support/statements.mjs';

const EFFECT = /^use(Layout|Insertion)?Effect$/;
/** The shared hooks that run what they are handed after a key as an effect does. A timer or a listener runs it later. */
const SHARED = /^use(OncePer|Subscription)$/;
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

/** Whether it is `setUrl` of the `const [url, setUrl] = useState()` beside the hook that is called. */
const setsState = (call, hook, names) =>
  meaningsOf(call.expression.text, hook, names).some(
    ({ name, initializer }) =>
      isCall(initializer) &&
      KEEPS_STATE.test(calledName(initializer)) &&
      name.elements[1]?.name.getText() === call.expression.text,
  );

/** More than setting state: a call, a `new`, a write that is not to a ref, a function left behind. */
const isMore = (node) =>
  isCall(node) ||
  ts.isNewExpression(node) ||
  ts.isFunctionLike(node) ||
  (isAssignment(node) && !node.left.getText().endsWith('.current'));

/** Whether a function does more than set state of its component. What it sets may be worked out in the same call. */
const doesMore = ({ body }, sets) =>
  nodesUnder(body, isMore).some((node) => !ts.findAncestor(node, sets));

/** `refetch`, of `refetch` or of `query.refetch`. */
const nameOf = (node) => (node?.name ?? node)?.text;

/** The function that a hook is handed: written there, or declared in the file and handed by its name. */
function functionOf(handed, names) {
  if (!handed || !ts.isIdentifier(handed)) return handed;
  return meaningsOf(handed.text, handed, names)
    .map((declared) => declared.initializer ?? declared)
    .find(({ body }) => body);
}

export default {
  rule: '.agents/rules/frontend-architecture.md#Render rules',
  fix: 'Work it out while it renders, start the component over with a `key`, or set it in the handler that changed it. What comes from outside React is read with `useSyncExternalStore`, as `apps/web/src/bots/bot-chat-body/bot-usage-card/hooks/use-usage-card.ts` does, or set in the callback that hears of it. Data is read by a query.',
  excusable: true,
  reads: (path) => isClient(path) && isProduction(path),
  file({ path, source, hit }) {
    const names = namesIn(source);
    for (const hook of nodesUnder(source, isCall)) {
      const isEffect = EFFECT.test(calledName(hook)) && !effectsBanned(path);
      if (!isEffect && !SHARED.test(calledName(hook))) continue;
      const handed = hook.arguments[isEffect ? 0 : 1];
      const says = (name) => `\`${name}(…)\` as \`${calledName(hook)}\` runs`;
      if (READS.test(nameOf(handed))) hit(handed, says(nameOf(handed)));
      const run = functionOf(handed, names);
      if (!ts.isFunctionLike(run)) continue;
      const sets = (node) => isCall(node) && setsState(node, hook, names);
      const isAboutState = isEffect || !doesMore(run, sets);
      for (const { call, isLater } of callsOf(run)) {
        if ((isAboutState && !isLater && sets(call)) || READS.test(calledName(call)))
          hit(call, says(calledName(call)));
      }
    }
  },
};
