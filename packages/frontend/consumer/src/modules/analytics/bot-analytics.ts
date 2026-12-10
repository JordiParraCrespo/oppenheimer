import type { BotAnalyticsReport } from '@oppenheimer/shared/schemas/bot-analytics';

export type {
  BotAnalyticsAutomation,
  BotAnalyticsEnding,
  BotAnalyticsRow,
  BotAnalyticsSkipReason,
  BotAnalyticsTotals,
  BotAnalyticsWaiting,
} from '@oppenheimer/shared/schemas/bot-analytics';

/** What a Bots tab read asks for: days in the reader's calendar and their zone. Bots have no project. */
export interface BotAnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
}

/**
 * What the bots did over a range, from their ledger, which a cleared chat
 * leaves whole, with the range it covers: every `…ByDay` follows `days`.
 */
export interface BotAnalytics extends BotAnalyticsReport {
  from: string;
  to: string;
  timeZone: string;
  days: string[];
}
