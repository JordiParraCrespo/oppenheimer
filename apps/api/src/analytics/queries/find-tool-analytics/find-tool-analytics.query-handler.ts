import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { analyticsDays, previousPlanStatsPeriod } from '@oppenheimer/shared';
import { BOT_LEDGER_READER } from '../../../bots-chat/bots-chat.di-tokens';
import type { BotLedgerReader } from '../../../bots-chat/database/bot-ledger.repository.port';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../../sessions/database/session-analytics.repository.port';
import { SESSION_ANALYTICS_READER } from '../../../sessions/sessions.di-tokens';
import { AnalyticsMapper } from '../../analytics.mapper';
import { type ToolRows, toolReport } from '../../domain/tool-analytics.policy';
import type { ToolAnalyticsResponseDto } from '../../dtos/tool-analytics.response.dto';
import { FindToolAnalyticsQuery } from './find-tool-analytics.query';

/**
 * AI's Tools page: the agents' tool calls per day from the sessions module's
 * meter, the bots' from their ledger, this range and the one before it.
 * Computed on read.
 */
@QueryHandler(FindToolAnalyticsQuery)
export class FindToolAnalyticsQueryHandler
  implements IQueryHandler<FindToolAnalyticsQuery, ToolAnalyticsResponseDto>
{
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(BOT_LEDGER_READER)
    private readonly bots: BotLedgerReader,
    private readonly mapper: AnalyticsMapper,
  ) {}

  async execute({ scope, range }: FindToolAnalyticsQuery): Promise<ToolAnalyticsResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId as string;
    const projectId = range.projectId ?? null;
    const withBots = projectId === null;
    const before = previousPlanStatsPeriod(range.from, range.to);
    const span = (from: string, to: string): SessionAnalyticsRange => ({
      organizationId,
      userId: scope.userId,
      from,
      to,
      timeZone: range.timeZone,
    });
    const [current, previous] = await Promise.all([
      this.read(span(range.from, range.to), withBots),
      this.read(span(before.from, before.to), withBots),
    ]);
    const days = analyticsDays(range.from, range.to);
    return this.mapper.toToolsResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone, projectId },
      previous: before,
      botsLeftOut: !withBots,
      days,
      report: toolReport(current, previous, days, projectId),
    });
  }

  private async read(range: SessionAnalyticsRange, withBots: boolean): Promise<ToolRows> {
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
