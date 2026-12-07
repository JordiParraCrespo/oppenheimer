import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { SessionsModule } from '../sessions/sessions.module';
import { TasksModule } from '../tasks/tasks.module';
import { AnalyticsMapper } from './analytics.mapper';
import { FindAnalyticsHttpController } from './queries/find-analytics/find-analytics.http.controller';
import { FindAnalyticsQueryHandler } from './queries/find-analytics/find-analytics.query-handler';
import { FindSessionAnalyticsHttpController } from './queries/find-session-analytics/find-session-analytics.http.controller';
import { FindSessionAnalyticsQueryHandler } from './queries/find-session-analytics/find-session-analytics.query-handler';

/**
 * Analytics: a person's time on sessions, the agents' tokens, their cost at API
 * prices, the plan's share, models and tools; and the Sessions tab, what the
 * agents did and how long they waited on the person. It owns no tables: it reads the
 * sessions module's measurements and the tasks module's links through the
 * ports they publish, and computes on read.
 */
@Module({
  imports: [CqrsModule, SessionsModule, TasksModule],
  controllers: [FindAnalyticsHttpController, FindSessionAnalyticsHttpController],
  providers: [FindAnalyticsQueryHandler, FindSessionAnalyticsQueryHandler, AnalyticsMapper],
})
export class AnalyticsModule {}
