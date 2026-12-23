import { Logger } from '@nestjs/common';
import { emailQueue, enqueueEmailBestEffort } from '../infrastructure/email-queue.util';

/**
 * A mail that could not be queued is logged by its job name. What breaks this:
 * the job's data in the record, whose recipient and link are a person's.
 */
vi.mock('bullmq', () => ({
  Queue: class {
    on = vi.fn();
    add = vi.fn();
  },
}));

describe('enqueueEmailBestEffort', () => {
  it('warns once with the job name and the fault, and never rejects', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.mocked(emailQueue.add).mockRejectedValue(new Error('Connection is closed.'));

    await expect(
      enqueueEmailBestEffort('welcome', { to: 'ana@example.com', name: 'Ana' }),
    ).resolves.toBeUndefined();

    expect(warn.mock.calls).toStrictEqual([
      [
        {
          message: 'Could not enqueue an email',
          jobName: 'welcome',
          error: 'Connection is closed.',
        },
      ],
    ]);
    warn.mockRestore();
  });
});
