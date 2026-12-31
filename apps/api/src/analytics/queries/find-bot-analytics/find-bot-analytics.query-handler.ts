import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { analyticsDays } from '@oppenheimer/shared';
import { ARTIFACT_COUNT_READER } from '../../../artifacts/artifacts.di-tokens';
import type { ArtifactCountReader } from '../../../artifacts/database/artifact.repository.port';
import { AUTOMATION_RUN_COUNT_READER } from '../../../automations/automations.di-tokens';
import type { AutomationRunCountReader } from '../../../automations/database/automation-run.repository.port';
import { BOT_NAME_READER } from '../../../bots/bots.di-tokens';
import type { BotNameReader } from '../../../bots/database/bot.repository.port';
import type { BotToolCatalog } from '../../../bots-chat/application/tools/bot-tool-catalog.port';
import { BOT_LEDGER_READER, BOT_TOOL_CATALOG } from '../../../bots-chat/bots-chat.di-tokens';
import type {
  BotLedgerRange,
  BotLedgerReader,
} from '../../../bots-chat/database/bot-ledger.repository.port';
import { botTab } from '../../domain/bot-tab.policy';
import type { BotAnalyticsResponseDto } from '../../dtos/bot-analytics.response.dto';
import { BotAnalyticsResponseMapper } from '../../dtos/bot-analytics-response.mapper';
import { FindBotAnalyticsQuery } from './find-bot-analytics.query';

/**
 * The Bots tab: what the bots did and spent from their ledger, which a
 * cleared chat leaves whole; every automation's runs, bots' and sessions',
 * since an automation is work set up to run without you; the artifacts
 * made that are still kept; and which tools a person can allow, so a card
 * approved every time is named a candidate for auto only where Allow exists.
 */
@QueryHandler(FindBotAnalyticsQuery)
export class FindBotAnalyticsQueryHandler
  implements IQueryHandler<FindBotAnalyticsQuery, BotAnalyticsResponseDto>
{
  constructor(
    @Inject(BOT_LEDGER_READER) private readonly ledger: BotLedgerReader,
    @Inject(BOT_NAME_READER) private readonly bots: BotNameReader,
    @Inject(AUTOMATION_RUN_COUNT_READER) private readonly runs: AutomationRunCountReader,
    @Inject(ARTIFACT_COUNT_READER) private readonly artifacts: ArtifactCountReader,
    @Inject(BOT_TOOL_CATALOG) private readonly tools: BotToolCatalog,
    private readonly mapper: BotAnalyticsResponseMapper,
  ) {}

  async execute({ scope, range }: FindBotAnalyticsQuery): Promise<BotAnalyticsResponseDto> {
    requireTenant(scope);
    const organizationId = scope.organizationId as string;
    const span: BotLedgerRange = {
      organizationId,
      from: range.from,
      to: range.to,
      timeZone: range.timeZone,
    };
    const [bots, usage, tools, turnTimes, decisions, goals, runs, artifacts] = await Promise.all([
      this.bots.namesById(scope),
      this.ledger.usageByHour(span),
      this.ledger.toolTotals(span),
      this.ledger.turnTimes(span),
      this.ledger.decisionTimes(span),
      this.ledger.goalEnds(span),
      this.runs.countsByDay(scope, span),
      this.artifacts.countMade(organizationId, span),
    ]);
    const days = analyticsDays(range.from, range.to);
    return this.mapper.toBotsResponse({
      range: { from: range.from, to: range.to, timeZone: range.timeZone },
      days,
      report: botTab({
        days,
        bots,
        usage,
        tools,
        turnTimes,
        decisions,
        goals,
        runs,
        artifacts,
        allowable: this.tools.allowable(),
      }),
    });
  }
}
