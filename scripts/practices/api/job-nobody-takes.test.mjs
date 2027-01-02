import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn } from '../support/harness.mjs';
import practice from './job-nobody-takes.mjs';

const ADAPTER = 'apps/api/src/sessions/infrastructure/outbox-session-wakes.adapter.ts';

const QUEUES = {
  'apps/api/src/queue/queue.module.ts': `const QUEUE_REGISTRATIONS = [
  { name: QUEUE_NAMES.SESSION_WAKES, defaultJobOptions: DURABLE_JOB_OPTIONS, stagedOnOutbox: true },
  { name: QUEUE_NAMES.SESSION_CHECKS, defaultJobOptions: { attempts: 3 }, stagedOnOutbox: true },
  { name: QUEUE_NAMES.HOST_RETENTION },
];`,
  'apps/api/src/sessions/infrastructure/session-wakes.processor.ts': `
// CHECK_SESSION_JOB goes on a queue of its own.
@Processor(QUEUE_NAMES.SESSION_WAKES, { concurrency: 2 })
class SessionWakesProcessor {
  async process(job: Job) { if (job.name !== DELIVER_WAKE_JOB && job.name !== 'nap') return; }
}`,
  'apps/api/src/sessions/infrastructure/session-checks.processor.ts': `
@Processor(QUEUE_NAMES.SESSION_CHECKS)
class SessionChecksProcessor { async process(job: Job) { if (job.name === CHECK_SESSION_JOB) check(); } }`,
  'apps/api/src/hosts/infrastructure/host-retention.processor.ts': `
@Processor(QUEUE_NAMES.HOST_RETENTION)
class HostRetentionProcessor { async process(job: Job) { if (job.name === PURGE_JOB) purge(); } }`,
};

/** The lines hit where these are staged, one on a line. */
const staging = (...jobs) =>
  hitsIn(practice, {
    ...QUEUES,
    [ADAPTER]: jobs.map((job) => `outbox.stageJob(manager, ${job});`).join('\n'),
  }).map((hit) => Number(hit.split(':')[1]));

test('a name its queue’s processor does not look for is a hit', () => {
  const lines = staging(
    "{ queue: QUEUE_NAMES.SESSION_WAKES, jobName: 'deliver-wake', payload }",
    '{ queue: QUEUE_NAMES.SESSION_WAKES, jobName: CHECK_SESSION_JOB, payload }',
  );
  assert.deepEqual(lines, [1, 2]);
});

test('a queue or a name typed where the job is staged is a hit, though the processor has the same', () => {
  const lines = staging(
    "{ queue: QUEUE_NAMES.SESSION_WAKES, jobName: 'nap', payload }",
    "{ queue: 'session-wakes', jobName: DELIVER_WAKE_JOB, payload }",
  );
  assert.deepEqual(lines, [1, 2]);
});

test('a queue the relay does not hold is a hit', () => {
  const lines = staging('{ queue: QUEUE_NAMES.HOST_RETENTION, jobName: PURGE_JOB, payload }');
  assert.deepEqual(lines, [1]);
});

test('a job for one of two queues has to be taken from both', () => {
  const either = 'isNap ? QUEUE_NAMES.SESSION_WAKES : QUEUE_NAMES.SESSION_CHECKS';
  assert.deepEqual(staging(`{ queue: ${either}, jobName: DELIVER_WAKE_JOB, payload }`), [1]);
});

test('a constant the processor has is not a hit, nor a name that a variable holds', () => {
  const lines = staging(
    '{ queue: QUEUE_NAMES.SESSION_WAKES, jobName: DELIVER_WAKE_JOB, payload }',
    '{ queue: QUEUE_NAMES.SESSION_CHECKS, jobName: CHECK_SESSION_JOB, payload }',
    '{ queue: QUEUE_NAMES.SESSION_WAKES, jobName: delivery.jobName, payload }',
  );
  assert.deepEqual(lines, []);
});

test('an object that stages no job is not read', () => {
  assert.deepEqual(staging('{ queue: QUEUE_NAMES.HOST_RETENTION, payload }'), []);
  assert.deepEqual(staging("{ jobName: 'unknown', jobId: job.id }"), []);
});
