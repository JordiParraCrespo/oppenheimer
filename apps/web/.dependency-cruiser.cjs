/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/web arch */
module.exports = require('@oppenheimer/tsconfig/depcruise/frontend-app.cjs')({
  product: 'consumer',
  platform: 'web',
  routes: 'src/routes',
  features: 'src/features',
  // Each came before the rule. Nothing is added here: a new one is a hook.
  libThatReads: [
    // Clears `inboxAnswered`, a store and not a query, with the rest of what a visit kept.
    '^src/features/inbox/lib/inbox-visit\\.ts$',
    // Its `planFilterBeforeLoad` is the `beforeLoad` that Plan's three routes share: it redirects.
    '^src/features/tasks/lib/plan-filter-memory\\.ts$',
    // Names `HOST_HOME`, a constant that the product exports from its React entry alone.
    '^src/features/tasks/lib/start-session\\.ts$',
  ],
});
