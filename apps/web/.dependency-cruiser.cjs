/** Architecture fitness rules. Run with: pnpm --filter @oppenheimer/web arch */
module.exports = require('@oppenheimer/tsconfig/depcruise/frontend-app.cjs')({
  product: 'consumer',
  platform: 'web',
  routes: 'src/routes',
  src: 'src',
  units: require('./units.cjs'),
  // Each came before the rule. Nothing is added here: a new one is a hook.
  libThatReads: [
    // Clears `inboxAnswered`, a store and not a query, with the rest of what a visit kept.
    '^src/inbox/lib/inbox-visit\\.ts$',
    // Its `planFilterBeforeLoad` is the `beforeLoad` that Plan's three routes share: it redirects.
    '^src/tasks/lib/plan-filter-memory\\.ts$',
    // Names `HOST_HOME`, a constant that the product exports from its React entry alone.
    '^src/tasks/lib/start-session\\.ts$',
  ],
});
