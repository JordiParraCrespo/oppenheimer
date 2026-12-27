import { heyApiSdk } from '@oppenheimer/api-client';
import { AppError } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ok, refused } from '../../../__tests__/sdk-answers';
import type { MilestoneEntity, MilestonePage } from '../task.entity';
import { TasksErrors } from '../tasks.errors';
import { TasksRepository } from '../tasks.repository';

vi.mock('@oppenheimer/api-client', () => ({
  heyApiSdk: {
    findWorkMilestones: vi.fn(),
    findMilestones: vi.fn(),
    updateTask: vi.fn(),
    moveTask: vi.fn(),
  },
}));

/**
 * The Work tab's open milestones, a page at a time from the API: past 20 the
 * panel said "and n more" and the rest could not be reached. The page asked
 * for goes to the API, and the pager reads where the answer sits in the whole
 * from its `meta`, so a page past the end draws the one the API answered.
 */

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

/**
 * The milestones came in one answer with no bound. A picker now asks for the
 * matches of what was typed, sent literally and within the API's length; a
 * lookup walks by cursor to a thousand and says when it stopped short.
 */
describe('TasksRepository milestones, a page at a time', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends the search as typed, trimmed and cut at the API’s length, and the projects as one list', async () => {
    vi.mocked(heyApiSdk.findMilestones).mockResolvedValueOnce(
      ok({ data: [], meta: { total: 0, limit: 20, nextCursor: null } }),
    );

    await new TasksRepository().findMilestonePage({
      projectIds: ['p-1', 'p-2'],
      q: `  50%_off ${'😀'.repeat(300)}`,
      limit: 20,
    });

    const sent = vi.mocked(heyApiSdk.findMilestones).mock.calls[0]?.[0]?.query;
    expect(sent?.projectIds).toBe('p-1,p-2');
    expect(sent?.q?.startsWith('50%_off 😀')).toBe(true);
    expect(sent?.q?.length).toBeLessThanOrEqual(200);
  });

  // A Plan filter naming a project that is gone narrows to no projects; a regression dropped the
  // empty list and offered every project's milestones.
  it('answers no milestones for a scope of no projects, without asking the API', async () => {
    const page = await new TasksRepository().findMilestonePage({ projectIds: [], limit: 20 });

    expect(page).toEqual({ items: [], total: 0, next: null });
    expect(heyApiSdk.findMilestones).not.toHaveBeenCalled();
  });

  it('walks by cursor, keeps what it read when a later page fails, and says it stopped short', async () => {
    const repository = new TasksRepository();
    const page = (ids: string[], next: string | null): MilestonePage => ({
      items: ids.map((id) => ({ id }) as MilestoneEntity),
      total: 0,
      next,
    });
    const findMilestonePage = vi
      .spyOn(repository, 'findMilestonePage')
      .mockResolvedValueOnce(page(['m-1'], 'c-1'))
      .mockRejectedValueOnce(new Error('down'));

    const walk = await repository.findEveryMilestone();

    expect(walk.items.map((row) => row.id)).toEqual(['m-1']);
    expect((walk.stoppedShort as AppError).code).toBe(TasksErrors.MILESTONES_STOPPED_SHORT.code);
    expect(findMilestonePage.mock.calls[1]?.[0]).toEqual({ cursor: 'c-1', limit: 100 });
  });
});

/**
 * The API takes a new status as a move. Regression: Edit task's Save dropped
 * the status and closed as if it had been saved.
 */
describe('TasksRepository.update', () => {
  const answer = (fields: object) =>
    ok({ id: 't-1', sessions: [], sessionIds: [], ...fields }) as never;
  const sent = (call: 'updateTask' | 'moveTask') =>
    vi.mocked(heyApiSdk[call]).mock.calls.map(([request]) => request.body);

  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('saves the other fields, then moves the task to the end of its new column', async () => {
    vi.mocked(heyApiSdk.updateTask).mockResolvedValueOnce(answer({ status: 'todo' }));
    vi.mocked(heyApiSdk.moveTask).mockResolvedValueOnce(answer({ status: 'review' }));

    const saved = await new TasksRepository().update('t-1', { title: 'Ship', status: 'review' });

    expect(sent('updateTask')).toEqual([{ title: 'Ship' }]);
    expect(sent('moveTask')).toEqual([{ status: 'review', position: 'end' }]);
    expect(saved.status).toBe('review');
  });

  it('only moves it when only the status changed, and only edits it when it did not', async () => {
    vi.mocked(heyApiSdk.moveTask).mockResolvedValueOnce(answer({ status: 'done' }));
    await new TasksRepository().update('t-1', { status: 'done' });
    expect(heyApiSdk.updateTask).not.toHaveBeenCalled();

    vi.mocked(heyApiSdk.updateTask).mockResolvedValueOnce(answer({ status: 'done' }));
    await new TasksRepository().update('t-1', { title: 'Ship' });
    expect(heyApiSdk.moveTask).toHaveBeenCalledOnce();
  });

  it('moves nothing when the edit is refused', async () => {
    vi.mocked(heyApiSdk.updateTask).mockResolvedValueOnce(refused(409) as never);
    const save = new TasksRepository().update('t-1', { title: 'Ship', status: 'done' });
    await expect(save).rejects.toBeInstanceOf(AppError);
    expect(heyApiSdk.moveTask).not.toHaveBeenCalled();
  });
});
