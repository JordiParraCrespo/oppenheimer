import { Inject, Injectable } from '@nestjs/common';
import { BOT_LEDGER_READER } from '../../bots-chat/bots-chat.di-tokens';
import type { BotLedgerReader } from '../../bots-chat/database/bot-ledger.repository.port';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../sessions/sessions.di-tokens';
import type { AnalyticsSources, BotSources } from '../domain/analytics-report.policy';

/**
 * What one range of Analytics is computed from, read from the modules that
 * own it: the sessions' time, tokens, tools and plan readings, and, unless
 * they are left out, the bots' spend from their ledger. The overview and the
 * breakdown read the same sources, so they count the same sessions.
 */
@Injectable()
export class AnalyticsSourcesResolver {
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(BOT_LEDGER_READER)
    private readonly bots: BotLedgerReader,
  ) {}

  async read(range: SessionAnalyticsRange, withBots: boolean): Promise<AnalyticsSources> {
    const [attention, tokens, tools, readings, bounds, bots] = await Promise.all([
      this.sessions.attentionByDay(range),
      this.sessions.tokensByHour(range),
      this.sessions.toolTotals(range),
      this.sessions.planReadings(range),
      this.sessions.bounds(range),
      withBots ? this.readBots(range) : null,
    ]);
    return { attention, tokens, tools, readings, ...bounds, bots };
  }

  private readBots({ userId: _, ...range }: SessionAnalyticsRange): Promise<BotSources> {
    return Promise.all([this.bots.usageByHour(range), this.bots.toolTotals(range)]).then(
      ([usage, tools]) => ({ usage, tools }),
    );
  }
}
