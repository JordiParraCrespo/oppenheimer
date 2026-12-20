import { heyApiSdk } from '@oppenheimer/api-client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TasksRepository } from '../tasks.repository';

vi.mock('@oppenheimer/api-client', () => ({
  heyApiSdk: { findWorkMilestones: vi.fn() },
}));

/**
 * The Work tab's open milestones, a page at a time from the API: past 20 the
 * panel said "and n more" and the rest could not be reached. The page asked
 * for goes to the API, and the pager reads where the answer sits in the whole
 * from its `meta`, so a page past the end draws the one the API answered.
 */

/** What the generated SDK resolves to on success. */
const ok = (data: unknown) => ({ data, response: { status: 200 } }) as never;

const query = {
  from: '2026-12-01',
  to: '2026-12-07',
  timeZone: 'Europe/Madrid',
  projectId: 'p-1',
  page: 2,
  limit: 10,
};

describe('TasksRepository.findWorkMilestones', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('asks for the page and reads the page answered, the total and the pages from meta', async () => {
    vi.mocked(heyApiSdk.findWorkMilestones).mockResolvedValueOnce(
      ok({
        data: [
          {
            milestoneId: 'm-1',
            name: 'Beta',
            projectId: 'p-1',
            done: 1,
            total: 4,
            projectedDate: '2027-01-04',
            late: true,
            pacePerWeek: 0.8,
          },
        ],
        meta: { total: 23, page: 2, limit: 10, totalPages: 3 },
      }),
    );

    const page = await new TasksRepository().findWorkMilestones(query);

    expect(vi.mocked(heyApiSdk.findWorkMilestones).mock.calls[0]?.[0]?.query).toEqual(query);
    expect(page).toEqual({
      rows: [
        {
          milestoneId: 'm-1',
          name: 'Beta',
          projectId: 'p-1',
          done: 1,
          total: 4,
          // Left out by the API: no target, read as none rather than undefined.
          targetDate: null,
          projectedDate: '2027-01-04',
          late: true,
          pacePerWeek: 0.8,
        },
      ],
      total: 23,
      page: 2,
      limit: 10,
      pages: 3,
    });
  });
});
