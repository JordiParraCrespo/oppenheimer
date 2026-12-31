import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ArtifactsModule } from '../artifacts/artifacts.module';
import { AutomationsModule } from '../automations/automations.module';
import { BotsModule } from '../bots/bots.module';
import { BotsChatModule } from '../bots-chat/bots-chat.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TasksModule } from '../tasks/tasks.module';
import { AnalyticsSourcesResolver } from './application/analytics-sources.resolver';
import { SessionTabSourcesResolver } from './application/session-tab-sources.resolver';
import { ToolSourcesResolver } from './application/tool-sources.resolver';
import { AnalyticsResponseMapper } from './dtos/analytics-response.mapper';
import { BotAnalyticsResponseMapper } from './dtos/bot-analytics-response.mapper';
import { ToolAnalyticsResponseMapper } from './dtos/tool-analytics-response.mapper';
import { FindAnalyticsHttpController } from './queries/find-analytics/find-analytics.http.controller';
import { FindAnalyticsQueryHandler } from './queries/find-analytics/find-analytics.query-handler';
import { FindAnalyticsBreakdownHttpController } from './queries/find-analytics-breakdown/find-analytics-breakdown.http.controller';
import { FindAnalyticsBreakdownQueryHandler } from './queries/find-analytics-breakdown/find-analytics-breakdown.query-handler';
import { FindBotAnalyticsHttpController } from './queries/find-bot-analytics/find-bot-analytics.http.controller';
import { FindBotAnalyticsQueryHandler } from './queries/find-bot-analytics/find-bot-analytics.query-handler';
import { FindLimitAnalyticsHttpController } from './queries/find-limit-analytics/find-limit-analytics.http.controller';
import { FindLimitAnalyticsQueryHandler } from './queries/find-limit-analytics/find-limit-analytics.query-handler';
import { FindSessionAnalyticsHttpController } from './queries/find-session-analytics/find-session-analytics.http.controller';
import { FindSessionAnalyticsQueryHandler } from './queries/find-session-analytics/find-session-analytics.query-handler';
import { FindSessionAnalyticsBreakdownHttpController } from './queries/find-session-analytics-breakdown/find-session-analytics-breakdown.http.controller';
import { FindSessionAnalyticsBreakdownQueryHandler } from './queries/find-session-analytics-breakdown/find-session-analytics-breakdown.query-handler';
import { FindToolAnalyticsHttpController } from './queries/find-tool-analytics/find-tool-analytics.http.controller';
import { FindToolAnalyticsQueryHandler } from './queries/find-tool-analytics/find-tool-analytics.query-handler';
import { FindToolAnalyticsBreakdownHttpController } from './queries/find-tool-analytics-breakdown/find-tool-analytics-breakdown.http.controller';
import { FindToolAnalyticsBreakdownQueryHandler } from './queries/find-tool-analytics-breakdown/find-tool-analytics-breakdown.query-handler';

/**
 * Analytics: a person's time on sessions, the agents' and the bots' tokens,
 * their cost at API prices, the plan's share, models, tools and limits; the
 * Sessions tab, what the agents did and how long they waited on the person;
 * and the Bots tab, what the bots did on their own. It owns no tables: it
 * reads the sessions module's measurements, the tasks module's links, the
 * bots' ledger, the automations' runs and the artifacts' count through the
 * ports they publish, and computes on read.
 */
@Module({
  imports: [
    CqrsModule,
    SessionsModule,
    TasksModule,
    BotsModule,
    BotsChatModule,
    AutomationsModule,
    ArtifactsModule,
  ],
  controllers: [
    FindAnalyticsBreakdownHttpController,
    FindAnalyticsHttpController,
    FindSessionAnalyticsBreakdownHttpController,
    FindSessionAnalyticsHttpController,
    FindToolAnalyticsBreakdownHttpController,
    FindToolAnalyticsHttpController,
    FindLimitAnalyticsHttpController,
    FindBotAnalyticsHttpController,
  ],
  providers: [
    FindAnalyticsQueryHandler,
    FindAnalyticsBreakdownQueryHandler,
    AnalyticsSourcesResolver,
    FindSessionAnalyticsQueryHandler,
    FindSessionAnalyticsBreakdownQueryHandler,
    SessionTabSourcesResolver,
    FindToolAnalyticsQueryHandler,
    FindToolAnalyticsBreakdownQueryHandler,
    ToolSourcesResolver,
    FindLimitAnalyticsQueryHandler,
    FindBotAnalyticsQueryHandler,
    AnalyticsResponseMapper,
    BotAnalyticsResponseMapper,
    ToolAnalyticsResponseMapper,
  ],
})
export class AnalyticsModule {}
