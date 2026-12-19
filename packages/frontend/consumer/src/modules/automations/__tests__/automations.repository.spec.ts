import { AppError } from '@oppenheimer/frontend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AutomationRunEntity, RunPage } from '../automation.entity';
import { AutomationsErrors } from '../automations.errors';
import { AutomationsRepository } from '../automations.repository';

/**
 * The Inbox's failed runs were the newest 100 of the day; past that the rest
 * never showed. `findEveryRun` walks every page of the filter, and a page
 * that fails after the first keeps the runs read and says it stopped short.
 */

const run = (id: string) => ({ id }) as AutomationRunEntity;

function page(ids: string[], total: number): RunPage {
  return {
    items: ids.map(run),
    total,
    page: 0,
    limit: 100,
    counts: { all: total, completed: 0, failed: total, running: 0 },
  };
}

describe('AutomationsRepository.findEveryRun', () => {
  let repository: AutomationsRepository;

  beforeEach(() => {
    repository = new AutomationsRepository();
  });

  it('reads page after page at the largest size until the total is read, each run once', async () => {
    const ids = (from: number, count: number) =>
      Array.from({ length: count }, (_, index) => `run-${from + index}`);
    const findRuns = vi
      .spyOn(repository, 'findRuns')
      .mockResolvedValueOnce(page(ids(0, 100), 230))
      // A newer failure pushed run-99 onto the second page: it is read once.
      .mockResolvedValueOnce(page(ids(99, 100), 231))
      .mockResolvedValueOnce(page(ids(199, 32), 231));

    const walk = await repository.findEveryRun({ statuses: ['failed'], window: '24h' });

    expect(walk.stoppedShort).toBeNull();
    expect(walk.items).toHaveLength(231);
    expect(findRuns.mock.calls.map(([filter]) => [filter.page, filter.limit])).toEqual([
      [1, 100],
      [2, 100],
      [3, 100],
    ]);
  });

  it('keeps the runs it read when a later page fails, and says it stopped short', async () => {
    vi.spyOn(repository, 'findRuns')
      .mockResolvedValueOnce(page(['run-1'], 150))
      .mockRejectedValueOnce(new AppError(AutomationsErrors.FETCH_RUNS_FAILED));

    const walk = await repository.findEveryRun({ statuses: ['failed'], window: '24h' });

    expect(walk.items.map((each) => each.id)).toEqual(['run-1']);
    expect(walk.stoppedShort).toMatchObject({ code: 'AUTOMATIONS_CLIENT_010' });
  });

  it('fails the read when the first page fails', async () => {
    vi.spyOn(repository, 'findRuns').mockRejectedValueOnce(
      new AppError(AutomationsErrors.FETCH_RUNS_FAILED),
    );
    await expect(
      repository.findEveryRun({ statuses: ['failed'], window: '24h' }),
    ).rejects.toMatchObject({ code: 'AUTOMATIONS_CLIENT_007' });
  });
});
