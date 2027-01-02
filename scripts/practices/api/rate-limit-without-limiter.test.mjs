import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './rate-limit-without-limiter.mjs';

const PROCESSOR = 'apps/api/src/inbox/infrastructure/inbox-notices.processor.ts';

/** The lines hit in a worker with these options, whose job ends in `process`. */
const at = (options, process, path = PROCESSOR) =>
  linesIn(
    practice,
    path,
    `import { Processor } from '@nestjs/bullmq';
@Processor(QUEUE_NAMES.INBOX_NOTICES${options})
class InboxNoticesProcessor extends WorkerHost {
  async process(job: Job): Promise<void> { ${process} }
}`,
  );

const HOLD = 'await this.queue.rateLimit(ms);';
const PUT_BACK = 'throw Worker.RateLimitError();';
const HOLD_ONCE_FAILED = `} @OnWorkerEvent('failed') async onFailed(): Promise<void> { ${HOLD}`;

test('a worker that holds its queue, or puts the job back for it, needs a limiter', () => {
  assert.deepEqual(at('', HOLD), [2]);
  assert.deepEqual(at('', PUT_BACK), [2]);
  assert.deepEqual(at(', { concurrency: 4 }', `${HOLD} ${PUT_BACK}`), [2]);
});

test('one that has it is not a hit, nor one whose options are written elsewhere', () => {
  const limited = ', { limiter: { max: 50, duration: 1_000 } }';
  assert.deepEqual(at(limited, HOLD), []);
  assert.deepEqual(at(limited, HOLD_ONCE_FAILED), []);
  assert.deepEqual(at(', { ...HELD, concurrency: 4 }', HOLD), []);
  assert.deepEqual(at(', WORKER_OPTIONS', HOLD), []);
});

test('a worker that never holds its queue needs none, and an adapter is no worker', () => {
  assert.deepEqual(at('', 'await this.commandBus.execute(command);'), []);
  assert.deepEqual(at('', HOLD, 'apps/api/src/inbox/infrastructure/ntfy.adapter.ts'), []);
});
