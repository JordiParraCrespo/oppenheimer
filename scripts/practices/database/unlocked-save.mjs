/**
 * TypeORM's `save` writes every column of the copy it is given, so a copy read
 * before someone else's change puts the old values back. So does an `update`
 * that is given the whole record. Both are for a row this method has locked; a
 * new row says `insert`.
 */
import { isApi, isProduction } from '../support/paths.mjs';
import {
  calledName,
  entityOf,
  functionAround,
  isManager,
  MANAGER_TYPE,
  methodCallsIn,
  namesIn,
  takesLock,
} from '../support/statements.mjs';

/** `super.save(…)`, `this.repository.save(…)`, `manager.save(…)`; not a port's own `save`. */
const isTypeOrm = (call, names) =>
  /^super\b|\bmanager\.save\(/.test(call.getText()) ||
  isManager(call.expression.expression) ||
  Boolean(entityOf(call, names));

/** The whole record a mapper makes, on its own or with a column beside it: `{ ...toRecord(note), at }`. */
const WHOLE_RECORD = /^(\{\s*\.\.\.)?(\w+\.)*(toPersistence|toRecord)\(/;

/** `.update({ id }, this.mapper.toPersistence(note))`, `.set(…)` and `.upsert(…)` of the same. */
const writesWholeRecord = (call) =>
  /^(update|set|upsert)$/.test(calledName(call)) &&
  call.arguments.some((given) => WHOLE_RECORD.test(given.getText()));

/** On a manager the method was given, the transaction and its lock are the caller's. */
function isCallers(call, method) {
  const takesManager = method.parameters.some(({ type }) =>
    MANAGER_TYPE.test(type?.getText() ?? ''),
  );
  return takesManager && !/^(super|this)\b/.test(call.getText());
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Writing an existing aggregate: versioned by default',
  fix: 'Read the row with a lock, change it and save it in one transaction, as `edit` in `apps/api/src/roles/database/role.repository.ts` does. An aggregate with a version is written with `writeVersioned`, and a new row with `insert`.',
  reads: (path) => isApi(path) && isProduction(path) && path.includes('/database/'),
  file(file) {
    const names = namesIn(file.source);
    for (const call of methodCallsIn(file.source)) {
      const isSave = calledName(call) === 'save' && isTypeOrm(call, names);
      if (!isSave && !writesWholeRecord(call)) continue;
      const method = functionAround(call);
      if (!method || takesLock(method, call) || isCallers(call, method)) continue;
      const what = isSave ? '`save`' : 'every column written';
      file.hit(call, `${what} on a row this method has not locked`);
    }
  },
};
