/**
 * A module's tables are written by its own repositories. A write from another
 * module goes past what the owner keeps true of its rows, and whoever changes
 * the table does not find it. Reading one in a join is fine.
 */
import { moduleOf } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { isApi, isProduction, SEED } from '../support/paths.mjs';
import { methodCallsIn, namesIn, writtenBy } from '../support/statements.mjs';
import { ownersOf } from '../support/tables.mjs';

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
