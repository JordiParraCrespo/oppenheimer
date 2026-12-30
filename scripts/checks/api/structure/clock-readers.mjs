const IN_MEMORY = 'epoch numbers it keeps in memory and compares';
const HANDS_ON = 'reads one instant and hands it to a rule that takes `now` as a number';

/**
 * The files that read `Date.now()`, each with why `Time` is not the better
 * read there. A file is listed for reading an instant, never for arithmetic.
 */
export const CLOCK_READS = {
  'analytics/application/session-tab-sources.resolver.ts': HANDS_ON,
  'analytics/queries/find-limit-analytics/find-limit-analytics.query-handler.ts': HANDS_ON,
  'auth/infrastructure/better-auth-session-cache.adapter.ts':
    'one instant shared by a comparison and a `Time` made from it',
  'auth/infrastructure/device-sessions.adapter.ts': 'compares an expiry',
  'bots-chat/modules/work/application/sessions/bot-session-watch.resolver.ts':
    'one instant shared by the watch and a `Time` made from it',
  'bots/infrastructure/openai-chatgpt-auth.adapter.ts': HANDS_ON,
  'database/new-migration.ts': "a migration's name carries the epoch milliseconds",
  'feature-flags/application/event-handlers/flag-configuration-changed.domain-event-handler.ts':
    "stands in for an event's missing epoch timestamp",
  'github/application/credentials/github-user-grant.resolver.ts': 'compares an expiry',
  'github/infrastructure/github-rest.adapter.ts':
    "a JWT's claims and GitHub's `expires_in` are in seconds",
  'outbox/infrastructure/backlog-metrics.adapter.ts': 'Prometheus takes epoch seconds',
  'queue/infrastructure/bull-board.util.ts': IN_MEMORY,
  'relay/infrastructure/browser-attach.gateway.ts': IN_MEMORY,
  'relay/infrastructure/coalescing-sender.util.ts': IN_MEMORY,
  'relay/infrastructure/preview-proxy.gateway.ts': IN_MEMORY,
  'relay/infrastructure/telegram-link.processor.ts': IN_MEMORY,
  'relay/infrastructure/whatsapp-link.processor.ts': IN_MEMORY,
  'sessions/application/activity/session-interaction.resolver.ts': IN_MEMORY,
  'sessions/application/event-handlers/session-wake-requested.domain-event-handler.ts': HANDS_ON,
  'throttling/infrastructure/redis-auth-failure-limiter.adapter.ts': IN_MEMORY,
};
