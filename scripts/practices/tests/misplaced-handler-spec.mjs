/**
 * A handler's spec sits in the handler's slice, where whoever changes the one finds the other. The
 * module's own `__tests__/` is for what its slices share, and for a theme that runs through several
 * pieces.
 *
 * A spec is a handler's when its name says so, or when one handler is all it tries: it takes no
 * other, what else of ours it builds is made to be given to something, and it expects nothing of a
 * function of the module (`expect(isArchived(bot))`).
 */
import ts from 'typescript';
import { MODULE } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { importedPaths } from '../support/imports.mjs';
import { nodesUnder } from '../support/statements.mjs';

/** A unit spec directly in a module's own `__tests__/`. */
const SPEC_OF_A_MODULE = new RegExp(
  `^apps/api/src/${MODULE}/__tests__/[^/]+(?<!\\.integration|\\.e2e)\\.spec\\.ts$`,
);
const NAMED_FOR_A_HANDLER = /\.(command|query)-handlers?\.spec\.ts$/;

/** A handler's file, by the slice it is in: `commands/archive-bot`. */
const HANDLER = /\/((?:commands|queries)\/[^/]+)\/[^/]+-handler\.ts$/;
/** Built to be sent, compared or put in the way, and never what a spec tries beside a handler. */
const NO_PIECE = /\/(commands|queries|domain|__tests__)\//;
/** Called in a handler's own spec too: a helper of its slice, or one that specs share. */
const NO_FUNCTION = /\/(commands|queries|__tests__)\//;

/** The handlers a spec takes, each once. */
const handlersIn = (paths) => [...new Set(paths.values())].filter((path) => HANDLER.test(path));

/** What something built is called: `const loader = new X()`, `loader = new X()`. */
const nameOf = ({ parent }) => (parent.name ?? parent.left)?.getText();

/** Whether something else the spec builds is given this one: in its arguments, or by its name. */
const isGiven = (built, all) =>
  all
    .filter((other) => other !== built)
    .flatMap((other) => nodesUnder(other, ts.isExpression))
    .some((part) => part === built || part.getText() === nameOf(built));

const isExpect = (node) => ts.isCallExpression(node) && node.expression.getText() === 'expect';

/** Whether the spec expects something of a function that is the module's and no slice's. */
function triesFunction(source, paths) {
  const [module] = source.fileName.split('/__tests__/');
  return nodesUnder(source, isExpect)
    .flatMap((node) => nodesUnder(node, ts.isCallExpression))
    .map(({ expression }) => paths.get(expression.getText()))
    .some((path) => path?.startsWith(`${module}/`) && !NO_FUNCTION.test(path));
}

function triesOneHandler(source, paths) {
  const [handler, another] = handlersIn(paths);
  if (!handler || another) return false;
  const all = nodesUnder(source, ts.isNewExpression);
  const from = ({ expression }) => paths.get(expression.getText());
  if (!all.some((built) => from(built) === handler)) return false;
  const pieces = all.filter((built) => from(built) && !NO_PIECE.test(from(built)));
  return pieces.every((piece) => isGiven(piece, all)) && !triesFunction(source, paths);
}

export default {
  rule: '.agents/rules/testing-backend.md#Where a spec lives',
  fix: 'Move it into the `__tests__/` of the slice, one spec for each handler. A spec that follows a theme through several handlers stays, and is named after the theme alone: `task-moves.spec.ts`.',
  reads: (path) => SPEC_OF_A_MODULE.test(path),
  file({ path, source, hit }) {
    const paths = importedPaths(source);
    if (!NAMED_FOR_A_HANDLER.test(path) && !triesOneHandler(source, paths)) return;
    const slices = handlersIn(paths).map((handler) => `\`${handler.match(HANDLER)[1]}\``);
    hit(1, `a handler's spec, outside ${slices.join(' and ') || 'its slice'}`);
  },
};
