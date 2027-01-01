/**
 * Better Auth keeps a copy of the account in each cached session, and a request
 * is judged by that copy. A write that goes past it leaves the old one there: a
 * banned person works on for as long as the session lives, and nothing fails.
 */
import { isApi, isProduction } from '../support/paths.mjs';
import { isWrite, methodsCalledOn } from '../support/ports.mjs';
import { methodCallsIn, namesIn, writtenBy } from '../support/statements.mjs';

const PORT = 'UserRepositoryPort';

/** The port whole, or what one caller needs of it: `Pick<UserRepositoryPort, 'edit'>`. */
const HELD = `(?:Pick<)?${PORT}`;

/** What answers that port. Its callers are the ones that owe the cache a word. */
const ITS_REPOSITORY = 'apps/api/src/users/database/user.repository.ts';

/** The tables a cached session is a copy of, by name and by entity. */
const COPIED = /^(user|session|UserOrmEntity|Session)$/;

/** Their owners. A write from any other module is `foreign-table-write`'s to refuse. */
const OWNERS = /^apps\/api\/src\/(auth|users)\//;

function checkCaller(file) {
  const write = methodsCalledOn(HELD, file.text).find(isWrite);
  if (!write) return;
  const line = file.lines.findIndex((text) => text.includes(`.${write}(`)) + 1;
  file.hit(line, `\`${write}\` on an account, and its cached sessions keep the old copy`);
}

function checkStatements(file) {
  const names = namesIn(file.source);
  for (const call of methodCallsIn(file.source)) {
    const table = writtenBy(call, names).find((name) => COPIED.test(name));
    if (table) file.hit(call, `writes ${table}, and nothing tells its cached sessions`);
  }
}

export default {
  rule: 'apps/api/AGENTS.md#Delegating façades (organizations, admin)',
  fix: 'Write the account through `UserRepositoryPort`. Take `SESSION_CACHE` and call `refreshUser(userId)` after the write, as `update-user.command-handler.ts` does, or `evictUser(userId)` before one that removes the sessions, as `delete-user.command-handler.ts` does.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path),
  file(file) {
    if (file.text.includes('@Inject(SESSION_CACHE)')) return;
    checkCaller(file);
    if (OWNERS.test(file.path) && file.path !== ITS_REPOSITORY) checkStatements(file);
  },
};
