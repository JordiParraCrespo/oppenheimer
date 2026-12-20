import { expect, test } from '@playwright/test';
import { getSession, signedUpContext } from '../../support/auth';
import { insertAttendedSessions } from '../../support/db';

interface Breakdown {
  data: {
    id: string;
    name: string | null;
    projectId: string | null;
    sessions: number;
    attendedSeconds: number;
  }[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Analytics' breakdown pages on the API: every session that counted is in
 * the total and on exactly one page, past the 500 the overview once cut its
 * list at, and `GET /analytics` no longer sends the list at all.
 */
test.describe('Analytics breakdown', () => {
  test('pages through 605 sessions, most attended first, and groups them by project', async () => {
    const { api, userId } = await signedUpContext('analytics');
    const { session } = (await (await getSession(api)).json()) as {
      session: { activeOrganizationId: string };
    };
    const { projectIds } = await insertAttendedSessions(session.activeOrganizationId, userId, 605);
    const range = { from: today(), to: today(), timeZone: 'UTC' };
    const breakdown = async (params: Record<string, string | number>) => {
      const answer = await api.get('/api/v1/analytics/breakdown', {
        params: { ...range, ...params },
      });
      expect(answer.status(), await answer.text()).toBe(200);
      return (await answer.json()) as Breakdown;
    };

    const first = await breakdown({ group: 'sessions', page: 1, limit: 10 });
    expect(first.meta).toEqual({ total: 605, page: 1, limit: 10, totalPages: 61 });
    expect(first.data.map((row) => row.name)).toEqual(
      Array.from({ length: 10 }, (_, i) => `Session ${String(i).padStart(4, '0')}`),
    );
    expect(first.data[0]).toMatchObject({ sessions: 1, attendedSeconds: 605 * 5 });

    const last = await breakdown({ group: 'sessions', page: 61, limit: 10 });
    expect(last.meta.page).toBe(61);
    expect(last.data.map((row) => row.name)).toEqual(
      ['0600', '0601', '0602', '0603', '0604'].map((n) => `Session ${n}`),
    );

    const pastTheEnd = await breakdown({ group: 'sessions', page: 99, limit: 10 });
    expect(pastTheEnd.meta.page).toBe(61);
    expect(pastTheEnd.data).toHaveLength(5);

    const projects = await breakdown({ group: 'projects', page: 1, limit: 10 });
    expect(projects.meta.total).toBe(2);
    expect(projects.data).toMatchObject([
      { id: projectIds[0], projectId: projectIds[0], name: null, sessions: 303 },
      { id: projectIds[1], projectId: projectIds[1], name: null, sessions: 302 },
    ]);

    const overview = await api.get('/api/v1/analytics', { params: range });
    expect(overview.status()).toBe(200);
    const body = (await overview.json()) as Record<string, unknown> & {
      totals: { attendedSeconds: number };
    };
    expect(body).not.toHaveProperty('sessions');
    expect(body.totals.attendedSeconds).toBe(((605 * 606) / 2) * 5);
  });

  test('refuses a limit past the API page maximum', async () => {
    const { api } = await signedUpContext('analytics-limit');
    const answer = await api.get('/api/v1/analytics/breakdown', {
      params: { from: today(), to: today(), timeZone: 'UTC', group: 'sessions', limit: 101 },
    });
    expect(answer.status()).toBe(400);
  });
});
