import { FileRule } from '../../../lib/rule-check.mjs';

const POLICY = 'live-poll.ts';

/**
 * How an app polls is one policy, `LIVE_POLL` in the product package's
 * `live-poll.ts`, the only file that names TanStack's polling options. A
 * `refetchInterval` anywhere else is a second policy nobody finds.
 */
export class Polling extends FileRule {
  files() {
    const ofPackages = this.tree.packageSources('src/react').filter(({ name }) => name !== POLICY);
    return [...this.tree.appSources, ...ofPackages];
  }

  *breachesIn({ text }) {
    if (!/\brefetchInterval\b/.test(text)) return;
    yield {
      says: `sets refetchInterval — polling is LIVE_POLL's (packages/frontend/consumer/src/react/${POLICY}): a package hook spreads usePollWhile(), and an app asks the package for the hook that polls`,
    };
  }
}
