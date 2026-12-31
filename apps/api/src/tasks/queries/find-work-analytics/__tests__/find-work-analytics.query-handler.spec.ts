import type { AccessScope } from '@oppenheimer/backend-authz';
import type { OrganizationId, ProjectId, SessionId, TaskId } from '@oppenheimer/shared';
import { testId } from '../../../../__tests__/ids.spec-support';
import { sessionAnalyticsReaderFake } from '../../../../sessions/__tests__/sessions-ports.spec-support';
import type { SessionAnalyticsReader } from '../../../../sessions/database/session-analytics.repository.port';
import { WorkTaskLogResolver } from '../../../application/work-task-log.resolver';
import type { WorkAnalyticsReader } from '../../../database/work-analytics.repository.port';
import { WorkAnalyticsResponseMapper } from '../../../dtos/work-analytics-response.mapper';
import { FindWorkAnalyticsQuery } from '../find-work-analytics.query';
import { FindWorkAnalyticsQueryHandler } from '../find-work-analytics.query-handler';

/**
 * How the Work tab joins Plan's reads to the sessions module's: which tasks a
 * measured session is attributed through. The SQL of each read is the tasks
 * integration spec's; the arithmetic is the policy spec's.
 */

const ORG = testId<OrganizationId>('org-1');
const PROJECT = testId<ProjectId>('project-1');
const MILESTONE = 'milestone-1';
const TASK = testId<TaskId>('task-1');
const SESSION = testId<SessionId>('session-1');

const scope: AccessScope = {
  userId: testId('user-1'),
  organizationId: ORG,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

/** A workspace with one task on a milestone and one session on it, and no Plan activity in the range. */
function work(): WorkAnalyticsReader {
  const links = [{ taskId: TASK, sessionId: SESSION, milestoneId: MILESTONE }];
  return {
    followedTasks: async () => [],
    taskEvents: async () => [],
    tasks: async () => [],
    tasksOfSessions: async (_organizationId, sessionIds) =>
      links.filter((link) => sessionIds.includes(link.sessionId)),
    blockedNow: async () => 0,
    milestones: async (_organizationId, ids) =>
      ids.includes(MILESTONE) ? [{ id: MILESTONE, name: 'Beta', projectId: PROJECT }] : [],
    openMilestoneCount: async () => 1,
    openMilestonePage: async () => ({ rows: [], total: 0, page: 1 }),
    retargets: async () => [],
    focusLoggedSince: async () => null,
  };
}

const sessions: Pick<SessionAnalyticsReader, 'attentionByDay' | 'tokensByHour'> = {
  attentionByDay: async () => [
    {
      sessionId: SESSION,
      projectId: PROJECT,
      hostId: testId('host-1'),
      agent: 'claude-code',
      day: '2026-12-02',
      openSeconds: 900,
      attendedSeconds: 600,
    },
  ],
  tokensByHour: async () => [],
};

describe('the Work tab’s attribution of sessions', () => {
  // Deriving the links from the tasks with Plan activity left a session on a quiet task out of its milestone's row, while its project's row counted it.
  it('counts a session measured in the range toward its task’s milestone, though the task had no Plan activity in it', async () => {
    const reader = work();
    const handler = new FindWorkAnalyticsQueryHandler(
      reader,
      sessionAnalyticsReaderFake(sessions),
      new WorkTaskLogResolver(reader),
      new WorkAnalyticsResponseMapper(),
    );
    const response = await handler.execute(
      new FindWorkAnalyticsQuery({
        scope,
        range: { from: '2026-11-30', to: '2026-12-06', timeZone: 'UTC' },
      }),
    );
    expect(response.projects.map((row) => [row.id, row.attendedSeconds])).toEqual([[PROJECT, 600]]);
    expect(response.milestoneRows.map((row) => [row.id, row.name, row.attendedSeconds])).toEqual([
      [MILESTONE, 'Beta', 600],
    ]);
  });
});
