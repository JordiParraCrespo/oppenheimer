import { followMilestone } from '../follow-milestone.policy';

describe('followMilestone', () => {
  it('answers what the filing that landed answered, after the ones that lost', async () => {
    const file = vi
      .fn<() => Promise<'saved' | 'milestone-changed'>>()
      .mockResolvedValueOnce('milestone-changed')
      .mockResolvedValue('saved');
    await expect(followMilestone(file)).resolves.toBe('saved');
    expect(file).toHaveBeenCalledTimes(2);
  });

  // What breaks this: a loop with no end while someone keeps moving the milestone.
  it('refuses with TASKS_007 when the milestone moves under every try', async () => {
    const file = vi.fn(async () => 'milestone-changed' as const);
    await expect(followMilestone(file)).rejects.toMatchObject({ code: 'TASKS_007' });
    expect(file).toHaveBeenCalledTimes(10);
  });
});
