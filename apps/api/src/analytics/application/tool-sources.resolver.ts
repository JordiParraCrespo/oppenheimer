import { Inject, Injectable } from '@nestjs/common';
import {
  analyticsDays,
  type OrganizationId,
  type ProjectId,
  previousPlanStatsPeriod,
  type UserId,
} from '@oppenheimer/shared';
import { BOT_LEDGER_READER } from '../../bots-chat/bots-chat.di-tokens';
import type { BotLedgerReader } from '../../bots-chat/database/bot-ledger.repository.port';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../sessions/sessions.di-tokens';
import { type ToolReport, type ToolRows, toolReport } from '../domain/tool-analytics.policy';

export interface ToolRangeAsked {
  organizationId: OrganizationId;
  userId: UserId;
  from: string;
  to: string;
  timeZone: string;
  projectId: ProjectId | null;
}

export interface ToolSources {
  previous: { from: string; to: string };
  botsLeftOut: boolean;
  days: string[];
  report: ToolReport;
}

/**
 * The Tools page's report, read from the modules that own the calls: the
 * agents' from the sessions' meter, the bots' from their ledger unless a
 * project leaves them out, this range and the one of the same length before
 * it. The page's figures and its table read it alike, so they count the same
 * tools.
 */
@Injectable()
export class ToolSourcesResolver {
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(BOT_LEDGER_READER)
    private readonly bots: BotLedgerReader,
  ) {}

  async read(asked: ToolRangeAsked): Promise<ToolSources> {
    const { projectId } = asked;
    const withBots = projectId === null;
    const before = previousPlanStatsPeriod(asked.from, asked.to);
    const span = (from: string, to: string): SessionAnalyticsRange => ({
      organizationId: asked.organizationId,
      userId: asked.userId,
      from,
      to,
      timeZone: asked.timeZone,
    });
    const [current, previous] = await Promise.all([
      this.readRange(span(asked.from, asked.to), withBots),
      this.readRange(span(before.from, before.to), withBots),
    ]);
    const days = analyticsDays(asked.from, asked.to);
    return {
      previous: before,
      botsLeftOut: !withBots,
      days,
      report: toolReport(current, previous, days, projectId),
    };
  }

  private async readRange(range: SessionAnalyticsRange, withBots: boolean): Promise<ToolRows> {
    const [sessions, bots] = await Promise.all([
      this.sessions.toolsByDay(range),
      withBots
        ? this.bots.toolsByDay({
            organizationId: range.organizationId,
            from: range.from,
            to: range.to,
            timeZone: range.timeZone,
          })
        : null,
    ]);
    return { sessions, bots };
  }
}
