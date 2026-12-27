import { DelayedError, Job } from 'bullmq';
import { commandBusFake } from '../../../__tests__/nest-fakes.spec-support';
import { queueFake } from '../../../__tests__/store-fakes.spec-support';
import type { RunApprovedCallOutcome } from '../../commands/run-approved-call/run-approved-call.command';
import { RUN_APPROVED_CALL_JOB } from '../../database/bot-approval.repository';
import { BotApprovalsProcessor } from '../bot-approvals.processor';

/**
 * The `bot-approvals` worker: a job whose call another worker may still be
 * making moves to delayed, which spends none of its attempts. What breaks it:
 * a job that ends there, leaving the approval running for good when the other
 * worker died; or one that throws, using up the retries while it waits.
 */
function setup(run: () => Promise<RunApprovedCallOutcome>) {
  const job = Object.assign(
    new Job(queueFake({}), RUN_APPROVED_CALL_JOB, { approvalId: 'approval-1', by: 'Ana' }, {}, '1'),
    { moveToDelayed: vi.fn<Job['moveToDelayed']>(async () => undefined) },
  );
  const processor = new BotApprovalsProcessor(commandBusFake(run));
  return { job, process: () => processor.process(job, 'token-1') };
}

describe('BotApprovalsProcessor', () => {
  it('ends the job when the call is over', async () => {
    const { job, process } = setup(async () => ({ comeBackAt: null }));
    await expect(process()).resolves.toBeUndefined();
    expect(job.moveToDelayed).not.toHaveBeenCalled();
  });

  it('comes back when the other worker must have ended, spending no attempt', async () => {
    const comeBackAt = new Date('2026-12-23T10:02:00Z');
    const { job, process } = setup(async () => ({ comeBackAt }));
    await expect(process()).rejects.toBeInstanceOf(DelayedError);
    expect(job.moveToDelayed).toHaveBeenCalledWith(comeBackAt.getTime(), 'token-1');
  });

  it('hands a failure back to the queue’s retries', async () => {
    const { job, process } = setup(async () => {
      throw new Error('the database is away');
    });
    await expect(process()).rejects.toThrow('the database is away');
    expect(job.moveToDelayed).not.toHaveBeenCalled();
  });
});
