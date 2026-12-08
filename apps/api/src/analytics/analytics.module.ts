import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { BotsChatModule } from '../bots-chat/bots-chat.module';
import { SessionsModule } from '../sessions/sessions.module';
import { TasksModule } from '../tasks/tasks.module';
import { AnalyticsMapper } from './analytics.mapper';
import { FindAnalyticsHttpController } from './queries/find-analytics/find-analytics.http.controller';
import { FindAnalyticsQueryHandler } from './queries/find-analytics/find-analytics.query-handler';
import { FindLimitAnalyticsHttpController } from './queries/find-limit-analytics/find-limit-analytics.http.controller';
import { FindLimitAnalyticsQueryHandler } from './queries/find-limit-analytics/find-limit-analytics.query-handler';
import { FindSessionAnalyticsHttpController } from './queries/find-session-analytics/find-session-analytics.http.controller';
import { FindSessionAnalyticsQueryHandler } from './queries/find-session-analytics/find-session-analytics.query-handler';
import { FindToolAnalyticsHttpController } from './queries/find-tool-analytics/find-tool-analytics.http.controller';
import { FindToolAnalyticsQueryHandler } from './queries/find-tool-analytics/find-tool-analytics.query-handler';

/**
 * Analytics: a person's time on sessions, the agents' and the bots' tokens,
 * their cost at API prices, the plan's share, models, tools and limits; and
 * the Sessions tab, what the agents did and how long they waited on the
 * person. It owns no tables: it reads the sessions module's measurements, the
 * bots' ledger and the tasks module's links through the ports they publish,
 * and computes on read.
 */
@Module({
  imports: [CqrsModule, SessionsModule, TasksModule, BotsChatModule],
  controllers: [
    FindAnalyticsHttpController,
    FindSessionAnalyticsHttpController,
    FindToolAnalyticsHttpController,
    FindLimitAnalyticsHttpController,
  ],
  providers: [
    FindAnalyticsQueryHandler,
    FindSessionAnalyticsQueryHandler,
    FindToolAnalyticsQueryHandler,
    FindLimitAnalyticsQueryHandler,
    AnalyticsMapper,
  ],
})
export class AnalyticsModule {}
