/**
 * A module's tables are written by its own repositories. A write from another
 * module goes past what the owner keeps true of its rows, and whoever changes
 * the table does not find it. Reading one in a join is fine.
 */
import { isApi, isProduction, SEED } from './support/paths.mjs';
import {
  calledName,
  entityOf,
  methodCallsIn,
  namesIn,
  tablesWritten,
  wordsOf,
} from './support/statements.mjs';
import { moduleOf, ownersOf } from './support/tables.mjs';

const WRITES = /^(insert|update|upsert|save|delete|remove|increment|decrement)$/;

/** The tables a call writes, or their entities. */
function writtenBy(call, names) {
  const name = calledName(call);
  if (name !== 'query') return WRITES.test(name) ? [entityOf(call, names)] : [];
  const [sql] = call.arguments;
  return sql ? tablesWritten(wordsOf(sql, names)) : [];
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#2. Dependencies between modules',
  fix: 'Ask the module that owns the table: a port of its that takes this transaction’s manager, as `UserRoleRepositoryPort.setRolesForUser` does, a command or an event.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && path !== SEED,
  prepare: ownersOf,
  file(file) {
    const names = namesIn(file.source);
    const writer = moduleOf(file.path);
    for (const call of methodCallsIn(file.source)) {
      for (const table of writtenBy(call, names)) {
        const owner = file.facts.get(table) ?? writer;
        if (owner !== writer) file.hit(call, `writes ${table}, a table of ${owner}`);
      }
    }
  },
};
