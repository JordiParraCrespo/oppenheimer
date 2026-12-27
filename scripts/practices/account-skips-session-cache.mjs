/**
 * Better Auth keeps a copy of the account in each cached session, and a request
 * is judged by that copy. A write that goes past it leaves the old one there: a
 * banned person works on for as long as the session lives, and nothing fails.
 */
import { isApi, isProduction } from './support/paths.mjs';
import { isWrite, methodsCalledOn } from './support/ports.mjs';

const PORT = 'UserRepositoryPort';

export default {
  rule: 'apps/api/AGENTS.md#Delegating façades (organizations, admin)',
  fix: 'Take `SESSION_CACHE` and call `refreshUser(userId)` after the write, as `update-user.command-handler.ts` does, or `evictUser(userId)` before one that removes the sessions, as `delete-user.command-handler.ts` does.',
  reads: (path) => isApi(path) && isProduction(path),
  file(file) {
    const write = methodsCalledOn(PORT, file.text).find(isWrite);
    if (!write || file.text.includes('@Inject(SESSION_CACHE)')) return;
    const line = file.lines.findIndex((text) => text.includes(`.${write}(`)) + 1;
    file.hit(line, `\`${write}\` on an account, and its cached sessions keep the old copy`);
  },
};
