import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import { analyticsDays, type ProjectId } from '@oppenheimer/shared';
import type {
  SessionAnalyticsRange,
  SessionAnalyticsReader,
} from '../../sessions/database/session-analytics.repository.port';
import {
  type SessionActivityReport,
  sessionActivityReport,
} from '../../sessions/domain/activity/session-activity.policy';
import { SESSION_ANALYTICS_READER } from '../../sessions/sessions.di-tokens';
import type {
  TaskOfSession,
  TaskSessionReader,
} from '../../tasks/database/task-session.repository.port';
import { TASK_SESSION_READER } from '../../tasks/tasks.di-tokens';
import { analyticsPeriod, taskIdsBySession } from '../domain/analytics-report.policy';
import { type SessionTabRow, sessionTabRows } from '../domain/session-tab.policy';

/** What one range of the Sessions tab is computed from. */
export interface SessionTabSources {
  days: string[];
  report: SessionActivityReport;
  rows: SessionTabRow[];
  /** The tasks holding the rows' sessions; empty when they were not asked for. */
  holders: TaskOfSession[];
}

/**
 * The Sessions tab's rows over every session that lived in the range: the
 * agents' time and your answers from the sessions' logs, your attended time
 * and each session's cost from the same per-session figures the AI tab reads,
 * and, when asked, the tasks holding them. The tab's figures and its table
 * read the same rows, so they count the same sessions.
 */
@Injectable()
export class SessionTabSourcesResolver {
  constructor(
    @Inject(SESSION_ANALYTICS_READER)
    private readonly sessions: SessionAnalyticsReader,
    @Inject(TASK_SESSION_READER)
    private readonly tasks: TaskSessionReader,
    private readonly clock: Clock,
  ) {}

  async read(
    range: SessionAnalyticsRange,
    projectId: ProjectId | null,
    withTasks: boolean,
  ): Promise<SessionTabSources> {
    const days = analyticsDays(range.from, range.to);
    const [activity, bounds, attention, tokens] = await Promise.all([
      this.sessions.activity(range, projectId),
      this.sessions.bounds(range),
      this.sessions.attentionByDay(range),
      this.sessions.tokensByHour(range),
    ]);
    const report = sessionActivityReport(activity, {
      days,
      timeZone: range.timeZone,
      ...bounds,
      now: this.clock.now().toEpochMilliseconds(),
    });
    // Only the per-session time and cost are read from this: no plan share,
    // so no readings and no tools.
    const measured = analyticsPeriod(
      { attention, tokens, tools: [], readings: [], bots: null, ...bounds },
      days,
      projectId,
    ).sessions;
    const holders = withTasks
      ? await this.tasks.tasksOfSessions(
          range.organizationId,
          report.rows.map((row) => row.sessionId),
        )
      : [];
    return {
      days,
      report,
      rows: sessionTabRows(report.rows, measured, taskIdsBySession(holders)),
      holders,
    };
  }
}
