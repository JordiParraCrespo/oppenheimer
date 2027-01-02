import { emptyScope } from '@oppenheimer/backend-authz';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { testId } from '../../__tests__/ids.spec-support';
import { sessionAnalyticsReaderFake } from '../../sessions/__tests__/sessions-ports.spec-support';
import { SessionTabSourcesResolver } from '../application/session-tab-sources.resolver';
import { AnalyticsResponseMapper } from '../dtos/analytics-response.mapper';
import { FindLimitAnalyticsQuery } from '../queries/find-limit-analytics/find-limit-analytics.query';
import { FindLimitAnalyticsQueryHandler } from '../queries/find-limit-analytics/find-limit-analytics.query-handler';

/**
 * Both reads stop at the module's clock. What breaks it: an open span counted
 * to the range's end, or a limits page drawn past now.
 */
const START = Time.fromDate(new Date('2026-12-01T00:00:00Z'));
const NOW = START.add(Duration.hours(12));
const clock = new FakeClock(NOW);
const range = { from: '2026-12-01', to: '2026-12-01', timeZone: 'UTC' };
const bounds = async () => ({
  start: START.toEpochMilliseconds(),
  end: START.add(Duration.days(1)).toEpochMilliseconds(),
});

describe('analytics as of now', () => {
  it('counts an agent still working up to now', async () => {
    const sources = new SessionTabSourcesResolver(
      sessionAnalyticsReaderFake({
        bounds,
        attentionByDay: async () => [],
        tokensByHour: async () => [],
        activity: async () => [
          {
            sessionId: testId('s1'),
            projectId: testId('p1'),
            hostId: testId('h1'),
            agent: 'claude-code',
            place: 'worktree',
            origin: 'person',
            createdAt: START.toEpochMilliseconds(),
            endedAt: null,
            events: [
              {
                kind: 'agent.observed',
                at: NOW.subtract(Duration.hours(2)).toEpochMilliseconds(),
                state: 'working',
                pull: null,
              },
            ],
          },
        ],
      }),
      { tasksOfSessions: async () => [] },
      clock,
    );

    const { report } = await sources.read(
      { ...range, organizationId: testId('org-1'), userId: testId('ana') },
      null,
      false,
    );

    expect(report.rows[0]?.workingSeconds).toBe(Duration.hours(2).toSeconds());
  });

  it('draws the plan’s limits as of now', async () => {
    const answer = await new FindLimitAnalyticsQueryHandler(
      sessionAnalyticsReaderFake({ bounds, planReadings: async () => [] }),
      new AnalyticsResponseMapper(),
      clock,
    ).execute(
      new FindLimitAnalyticsQuery({ scope: emptyScope(testId('ana'), testId('org-1')), range }),
    );

    expect(answer.now).toBe(NOW.toEpochMilliseconds());
  });
});
