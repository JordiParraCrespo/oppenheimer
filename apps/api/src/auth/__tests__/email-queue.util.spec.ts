import { Logger } from '@nestjs/common';
import { QUEUE_NAMES } from '@oppenheimer/shared';
import {
  AuthEmailQueue,
  emailQueue,
  enqueueEmailBestEffort,
} from '../infrastructure/email-queue.util';

/**
 * When the queue Better Auth mails on is built and closed, and what a mail that
 * could not be queued does to its caller. The same life on a real Redis is
 * `email-queue.integration.spec.ts`.
 */
const bull = vi.hoisted(() => ({
  opened: vi.fn(),
  on: vi.fn(),
  add: vi.fn(),
  close: vi.fn(),
}));

vi.mock('bullmq', () => ({
  Queue: class {
    on = bull.on;
    add = bull.add;
    close = bull.close;
    constructor(...args: unknown[]) {
      bull.opened(...args);
    }
  },
}));

const DATA = { to: 'ana@example.com', name: 'Ana' };

beforeEach(() => {
  for (const mock of Object.values(bull)) mock.mockReset();
  bull.close.mockResolvedValue(undefined);
});

describe('AuthEmailQueue', () => {
  it('builds one queue for concurrent first emails and closes it once', async () => {
    const queue = new AuthEmailQueue();
    expect(bull.opened).not.toHaveBeenCalled();

    await Promise.all([queue.add('welcome', DATA), queue.add('email-verification', DATA)]);
    await Promise.all([queue.close(), queue.onApplicationShutdown()]);
    await queue.close();

    expect(bull.opened).toHaveBeenCalledTimes(1);
    expect(bull.add.mock.calls).toEqual([
      ['welcome', DATA],
      ['email-verification', DATA],
    ]);
    expect(bull.close).toHaveBeenCalledTimes(1);
  });

  it('closes without building a queue no email needed', async () => {
    const queue = new AuthEmailQueue();

    await expect(queue.close()).resolves.toBeUndefined();

    expect(bull.opened).not.toHaveBeenCalled();
    expect(bull.close).not.toHaveBeenCalled();
  });

  it.each([
    { when: 'before any email', first: [] },
    { when: 'after one', first: ['welcome'] },
  ])('refuses an email once closed $when, and opens no connection for it', async ({ first }) => {
    const queue = new AuthEmailQueue();
    for (const name of first) await queue.add(name, DATA);
    await queue.close();

    await expect(queue.add('password-reset', DATA)).rejects.toThrow('closed');

    expect(bull.opened).toHaveBeenCalledTimes(first.length);
    expect(bull.add).toHaveBeenCalledTimes(first.length);
  });

  /**
   * BullMQ's default holds an `add` until the first connection is ready, so a
   * reset requested while Redis is down would hang until it came back.
   */
  it('does not make the first email wait for Redis to be ready', async () => {
    await new AuthEmailQueue().add('welcome', DATA);

    expect(bull.opened).toHaveBeenCalledWith(
      QUEUE_NAMES.EMAIL,
      expect.objectContaining({ skipWaitingForReady: true, skipVersionCheck: true }),
    );
  });

  it('lets the application finish shutting down when Redis fails the close', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const queue = new AuthEmailQueue();
    await queue.add('welcome', DATA);
    bull.close.mockRejectedValue(new Error('Reached the max retries'));

    await expect(queue.onApplicationShutdown()).resolves.toBeUndefined();

    expect(warn.mock.calls).toStrictEqual([
      [{ message: 'Redis connection error', error: 'Reached the max retries' }],
    ]);
    await expect(queue.close()).rejects.toThrow('Reached the max retries');
    warn.mockRestore();
  });

  it('logs a connection error instead of leaving it unhandled', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    await new AuthEmailQueue().add('welcome', DATA);

    const [event, listener] = bull.on.mock.calls[0];
    listener(new Error('connect ECONNREFUSED'));

    expect(event).toBe('error');
    expect(warn.mock.calls).toStrictEqual([
      [{ message: 'Redis connection error', error: 'connect ECONNREFUSED' }],
    ]);
    warn.mockRestore();
  });
});

describe('an email that could not be queued', () => {
  beforeEach(() => {
    bull.add.mockRejectedValue(new Error('Connection is closed.'));
  });

  it('fails the caller that waits for it', async () => {
    await expect(emailQueue.add('password-reset', DATA)).rejects.toThrow('Connection is closed.');
  });

  /** What breaks this: the job's data in the record, whose recipient and link are a person's. */
  it('is a warning with the job name and the fault when it is best-effort', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    await expect(enqueueEmailBestEffort('welcome', DATA)).resolves.toBeUndefined();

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
