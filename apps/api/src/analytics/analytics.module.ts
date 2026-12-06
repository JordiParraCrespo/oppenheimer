import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { SessionsModule } from '../sessions/sessions.module';
import { TasksModule } from '../tasks/tasks.module';
import { AnalyticsMapper } from './analytics.mapper';
import { FindAnalyticsHttpController } from './queries/find-analytics/find-analytics.http.controller';
import { FindAnalyticsQueryHandler } from './queries/find-analytics/find-analytics.query-handler';

/**
 * Analytics: a person's time on sessions, the agents' tokens, their cost at API
 * prices, the plan's share, models and tools. It owns no tables: it reads the
 * sessions module's measurements and the tasks module's links through the
 * ports they publish, and computes on read.
 */
@Module({
  imports: [CqrsModule, SessionsModule, TasksModule],
  controllers: [FindAnalyticsHttpController],
  providers: [FindAnalyticsQueryHandler, AnalyticsMapper],
})
export class AnalyticsModule {}
