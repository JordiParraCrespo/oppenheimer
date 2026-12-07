import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ArtifactsModule } from '../artifacts/artifacts.module';
import { AutomationsModule } from '../automations/automations.module';
import { BotsModule } from '../bots/bots.module';
import { BotsChatModule } from '../bots-chat/bots-chat.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TasksModule } from '../tasks/tasks.module';
import { AnalyticsMapper } from './analytics.mapper';
import { FindAnalyticsHttpController } from './queries/find-analytics/find-analytics.http.controller';
import { FindAnalyticsQueryHandler } from './queries/find-analytics/find-analytics.query-handler';
import { FindBotAnalyticsHttpController } from './queries/find-bot-analytics/find-bot-analytics.http.controller';
import { FindBotAnalyticsQueryHandler } from './queries/find-bot-analytics/find-bot-analytics.query-handler';
import { FindSessionAnalyticsHttpController } from './queries/find-session-analytics/find-session-analytics.http.controller';
import { FindSessionAnalyticsQueryHandler } from './queries/find-session-analytics/find-session-analytics.query-handler';

/**
 * Analytics: a person's time on sessions, the agents' tokens, their cost at API
 * prices, the plan's share, models and tools; and the Sessions tab, what the
 * agents did and how long they waited on the person; and the Bots tab, what the
 * bots did on their own. It owns no tables: it reads the sessions module's
 * measurements, the tasks module's links, the bots' ledger, the automations'
 * runs and the artifacts' count through the ports they publish, and computes
 * on read.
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
    FindAnalyticsHttpController,
    FindSessionAnalyticsHttpController,
    FindBotAnalyticsHttpController,
  ],
  providers: [
    FindAnalyticsQueryHandler,
    FindSessionAnalyticsQueryHandler,
    FindBotAnalyticsQueryHandler,
    AnalyticsMapper,
  ],
})
export class AnalyticsModule {}
