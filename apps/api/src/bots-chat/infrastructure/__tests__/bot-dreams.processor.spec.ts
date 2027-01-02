/**
 * The `bot-dreams` worker: a provider that refused for rate delays the job
 * until the reset, without spending an attempt; one that refused for good
 * ends it; any other failure goes back to the queue's retries.
 */

import { BotCompletionError } from '@oppenheimer/backend-agents';
import { Duration } from '@oppenheimer/backend-core';
import { LlmRateLimitError } from '@oppenheimer/backend-llm';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import { DelayedError, Job } from 'bullmq';
import { testId } from '../../../__tests__/ids.spec-support';
import { commandBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../../__tests__/store-fakes.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { DREAM_BOT_MEMORY_JOB } from '../../database/bot-memory-dream.repository';
import { BotDreamsProcessor } from '../bot-dreams.processor';

/** The worker on a command that fails with this. */
function refusedWith(error: Error) {
  const job = Object.assign(
    new Job(
      queueFake({}),
      DREAM_BOT_MEMORY_JOB,
      { organizationId: testId<OrganizationId>('org-1'), botId: testId<BotId>('bot-1') },
      {},
      'job-1',
    ),
    { moveToDelayed: vi.fn<Job['moveToDelayed']>(async () => undefined) },
  );
  const commands = commandBusFake(async () => {
    throw error;
  });
  return { job, run: () => new BotDreamsProcessor(commands, CALL_CLOCK).process(job, 'token-1') };
}

describe('BotDreamsProcessor', () => {
  const reset = CALL_CLOCK.now().add(Duration.minutes(5)).toDate();
  const aMinuteOn = CALL_CLOCK.now().add(Duration.minutes(1)).toDate();

  // What breaks this: a rate limit spending the job's attempts, and the dream lost.
  it.each([
    ['the reset the provider named', reset, reset],
    ['a minute on when it named none', null, aMinuteOn],
  ])('delays a job refused for rate until %s', async (_until, resetAt, expected) => {
    const { job, run } = refusedWith(new LlmRateLimitError('anthropic', '429', resetAt));
    await expect(run()).rejects.toBeInstanceOf(DelayedError);
    expect(job.moveToDelayed).toHaveBeenCalledWith(expected.getTime(), 'token-1');
  });

  // What breaks this: a workspace out of credit paying eight attempts for each
  // dream, and the last one reported as a fault of ours.
  it.each(['usage_limit', 'credential', 'refused', 'context'] as const)(
    'ends the job without a retry when the same request would be refused again (%s)',
    async (failure) => {
      const { job, run } = refusedWith(new BotCompletionError('Credit is too low', failure));
      await expect(run()).resolves.toBeUndefined();
      expect(job.moveToDelayed).not.toHaveBeenCalled();
    },
  );

  // The quiet end must not hide our own faults, nor a provider that is down.
  it.each(['unavailable', 'other', null] as const)(
    'hands a %s completion failure back to the queue’s retries',
    async (failure) => {
      const { run } = refusedWith(new BotCompletionError('The completion failed', failure));
      await expect(run()).rejects.toBeInstanceOf(BotCompletionError);
    },
  );

  it('hands any other failure back to the queue’s retries', async () => {
    const { job, run } = refusedWith(new Error('model unavailable'));
    await expect(run()).rejects.toThrow('model unavailable');
    expect(job.moveToDelayed).not.toHaveBeenCalled();
  });
});
