import { VersionConflictException } from '@oppenheimer/backend-ddd';
import { describe, expect, it, vi } from 'vitest';
import type { TaskWriteOutcome } from '../../database/task.repository.port';
import { editOverRivals } from '../edit-over-rivals.policy';

const NAMED_VERSION = 3;

describe('editOverRivals', () => {
  it('runs the edit again when another write landed first', async () => {
    const edit = vi
      .fn<() => Promise<TaskWriteOutcome>>()
      .mockResolvedValueOnce('version-conflict')
      .mockResolvedValueOnce('saved');
    await editOverRivals('Task 1', undefined, edit);
    expect(edit).toHaveBeenCalledTimes(2);
  });

  it('refuses at once an edit of a version named, saying what it lost to', async () => {
    const edit = vi.fn<() => Promise<TaskWriteOutcome>>(async () => 'version-conflict');
    await expect(editOverRivals('Task 1', NAMED_VERSION, edit)).rejects.toMatchObject({
      code: 'TASKS_008',
      detail: expect.stringContaining('Task 1'),
      cause: expect.any(VersionConflictException),
    });
    expect(edit).toHaveBeenCalledTimes(1);
  });

  it('lets any other failure surface as itself', async () => {
    const lost = new Error('the connection was lost');
    await expect(
      editOverRivals('Task 1', NAMED_VERSION, async () => {
        throw lost;
      }),
    ).rejects.toBe(lost);
  });
});
