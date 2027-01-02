/**
 * A use case is handed the `manager` of a transaction to pass it on to its ports.
 * What it runs on it itself is a read or a write that no fake of a port sees. No
 * import rule sees it either, since the file loads nothing of TypeORM.
 */
import ts from 'typescript';
import { MODULE } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { isApi, isProduction } from '../support/paths.mjs';
import {
  calledName,
  managersAround,
  namesIn,
  nodesUnder,
  wordsOf,
} from '../support/statements.mjs';

/** The places from which the API's import rule `typeorm-stays-in-the-adapters` keeps TypeORM. */
const ASKS_A_PORT = new RegExp(
  `^apps/api/src/${MODULE}/(${[
    '(domain|commands|queries|application|dtos|guards|decorators|interceptors)/',
    '(database|infrastructure)/[^/]+\\.mapper\\.ts$',
    '[^/]+\\.(di-tokens|resource)\\.ts$',
  ].join('|')})`,
);

const SQL = /^\s*(SELECT|WITH|INSERT|UPDATE|DELETE|MERGE|TRUNCATE|LOCK)\b/i;

/** `manager.findOne(…)`, on what a transaction hands its callback, whatever that calls it. */
function isOnManager(call) {
  const { expression: receiver } = call.expression;
  return receiver !== undefined && managersAround(call).includes(receiver.text);
}

export default {
  rule: 'apps/api/ARCHITECTURE.md#The one rule that matters',
  fix: 'Give the repository a method that runs it. Where it belongs to a transaction of the use case, hand the method its `manager`, as `feature-flags/commands/toggle-feature-flag/toggle-feature-flag.command-handler.ts` does with `findOneByKey` and `save`.',
  reads: (path) => isApi(path) && isProduction(path) && ASKS_A_PORT.test(path),
  file({ source, textOf, hit }) {
    const names = namesIn(source);
    const isSql = (call) =>
      calledName(call) === 'query' &&
      call.arguments.some((given) => SQL.test(wordsOf(given, names)));
    for (const call of nodesUnder(source, ts.isCallExpression)) {
      if (isOnManager(call) || isSql(call))
        hit(call, `\`${textOf(call.expression)}\` past every port`);
    }
  },
};
