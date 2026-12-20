import { expect, test } from '@playwright/test';
import { getSession, signedUpContext } from '../../support/auth';
import { query } from '../../support/db';

interface MilestonePage {
  data: {
    milestoneId: string;
    name: string;
    done: number;
    total: number;
    targetDate?: string | null;
    late: boolean;
  }[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

const today = () => new Date().toISOString().slice(0, 10);

/**
 * Analytics' Work tab pages its open milestones on the API: past 20 the
 * panel said "and n more" and the rest could not be reached, and past 500
 * the tab's read left them out. Every open milestone is on exactly one page,
 * late ones first, the total counts them all, and the tab's own read only
 * says how many there are.
 */
test.describe('Work tab milestones', () => {
  test('walks 13 open milestones five at a time, late first, each once, with their total', async () => {
    const { api } = await signedUpContext('workmilestones', { verified: true });
    const { session } = (await (await getSession(api)).json()) as {
      session: { activeOrganizationId: string };
    };
    const [project] = await query<{ id: string }>(
      `INSERT INTO "project" ("organizationId", "name", "slug")
       VALUES ($1, 'Milestones', 'milestones-' || substr(md5(random()::text), 1, 8)) RETURNING "id"`,
      [session.activeOrganizationId],
    );
    const projectId = project?.id as string;

    // Five whose target has passed (late), four due in 2099, four with none: each one of two done.
    const targets = [
      ...Array.from({ length: 5 }, () => '2020-01-01'),
      ...Array.from({ length: 4 }, () => '2099-01-01'),
      ...Array.from({ length: 4 }, () => null),
    ];
    const names: string[] = [];
    for (const [i, targetDate] of targets.entries()) {
      // Names made in reverse, so the order within a target is by name, not by creation.
      const name = `M${String(targets.length - i).padStart(2, '0')}`;
      const created = await api.post('/api/v1/milestones', {
        data: { name, projectId, targetDate },
      });
      expect(created.status(), await created.text()).toBe(201);
      const { id: milestoneId } = (await created.json()) as { id: string };
      for (const status of ['done', 'todo']) {
        const task = await api.post('/api/v1/tasks', {
          data: { title: `${name} ${status}`, status, milestoneId },
        });
        expect(task.status(), await task.text()).toBe(201);
      }
      names.push(name);
    }
    const expected = [
      ...names.slice(0, 5).sort(),
      ...names.slice(5, 9).sort(),
      ...names.slice(9).sort(),
    ];

    const range = { from: today(), to: today(), timeZone: 'UTC' };
    const page = async (params: Record<string, string | number>) => {
      const answer = await api.get('/api/v1/plan/analytics/milestones', {
        params: { ...range, ...params },
      });
      expect(answer.status(), await answer.text()).toBe(200);
      return (await answer.json()) as MilestonePage;
    };

    const pages = [
      await page({ page: 1, limit: 5 }),
      await page({ page: 2, limit: 5 }),
      await page({ page: 3, limit: 5 }),
    ];
    expect(pages.map((answer) => answer.meta)).toEqual(
      [1, 2, 3].map((n) => ({ total: 13, page: n, limit: 5, totalPages: 3 })),
    );
    const walked = pages.flatMap((answer) => answer.data);
    expect(walked.map((row) => row.name)).toEqual(expected);
    expect(walked.map((row) => row.late)).toEqual(targets.map((_, i) => i < 5));
    expect(walked.every((row) => row.done === 1 && row.total === 2)).toBe(true);

    const pastTheEnd = await page({ page: 99, limit: 5 });
    expect(pastTheEnd.meta.page).toBe(3);
    expect(pastTheEnd.data.map((row) => row.name)).toEqual(expected.slice(10));

    // Ten a page unless asked, and the project narrows the list.
    const first = await page({ projectId });
    expect(first.meta).toEqual({ total: 13, page: 1, limit: 10, totalPages: 2 });

    // The tab's own read says how many are open, and lists none of them.
    const tab = await api.get('/api/v1/plan/analytics', { params: range });
    expect(tab.status(), await tab.text()).toBe(200);
    const body = (await tab.json()) as Record<string, unknown>;
    expect(body.openMilestones).toBe(13);
    expect(body).not.toHaveProperty('milestones');
    expect(body).not.toHaveProperty('milestonesTruncated');
    expect(body).not.toHaveProperty('truncated');
  });

  test('refuses a page of more than 50 milestones', async () => {
    const { api } = await signedUpContext('workmilestones-limit');
    const answer = await api.get('/api/v1/plan/analytics/milestones', {
      params: { from: today(), to: today(), timeZone: 'UTC', limit: 51 },
    });
    expect(answer.status()).toBe(400);
  });
});
