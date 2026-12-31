import { WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { type ErrorReportContext, ErrorReporter } from '@oppenheimer/backend-error-reporting';
import { type Job, Worker } from 'bullmq';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { redisFake } from '../../__tests__/store-fakes.spec-support';
import { JobFailureReportingAdapter } from '../infrastructure/job-failure-reporting.adapter';

class RecordingReporter extends ErrorReporter {
  readonly enabled = true;
  readonly reports: { error: unknown; context?: ErrorReportContext }[] = [];
  capture(error: unknown, context?: ErrorReportContext): string {
    this.reports.push({ error, context });
    return 'id';
  }
  async flush(): Promise<boolean> {
    return true;
  }
}

/** A worker with no processor and no connection: it takes no job, only emits what a test makes it. */
function idleWorker(): Worker {
  const connection: Redis = redisFake({ duplicate: () => connection });
  connection.options.maxRetriesPerRequest = null;
  return new Worker('automation-runs', null, {
    connection,
    autorun: false,
    skipVersionCheck: true,
  });
}

/** A processor as `@nestjs/bullmq` leaves it: its worker made. */
@Injectable()
class SomeProcessor extends WorkerHost {
  private readonly made = idleWorker();
  override get worker(): Worker {
    return this.made;
  }
  async process(): Promise<void> {}
}

function job(attemptsMade: number, attempts: number | undefined): Job {
  return { id: 'j1', name: 'run', attemptsMade, opts: { attempts }, failedReason: 'boom' } as Job;
}

async function boot() {
  const reporter = new RecordingReporter();
  const moduleRef = await Test.createTestingModule({
    imports: [DiscoveryModule],
    providers: [
      SomeProcessor,
      JobFailureReportingAdapter,
      { provide: ErrorReporter, useValue: reporter },
    ],
  }).compile();
  await moduleRef.init();
  return { reporter, worker: moduleRef.get(SomeProcessor).worker };
}

// Regression: a job that ran out of retries vanishing into Bull Board's failed
// list with nobody told, or every retried attempt paging someone.
describe('JobFailureReportingAdapter', () => {
  it('reports a job once it is out of retries, grouped by queue and job', async () => {
    const { reporter, worker } = await boot();
    const error = new Error('boom');

    worker.emit('failed', job(3, 8), error, 'active');
    expect(reporter.reports).toEqual([]);

    worker.emit('failed', job(8, 8), error, 'active');
    expect(reporter.reports).toEqual([
      {
        error: expect.objectContaining({ name: 'Error', message: 'boom', stack: error.stack }),
        context: {
          level: 'error',
          tags: { 'queue.name': 'automation-runs', 'queue.job': 'run', 'queue.attempts': 8 },
          extra: { jobId: 'j1', failedReason: 'boom' },
          fingerprint: ['queue-job-failed', 'automation-runs', 'run', 'Error'],
        },
      },
    ]);
  });

  it('reports a single-attempt job and an unrecoverable one on the first failure', async () => {
    const { reporter, worker } = await boot();
    worker.emit('failed', job(1, undefined), new Error('once'), 'active');
    const unrecoverable = Object.assign(new Error('stop'), { name: 'UnrecoverableError' });
    worker.emit('failed', job(1, 8), unrecoverable, 'active');
    expect(reporter.reports.map((report) => report.error)).toEqual([
      expect.objectContaining({ message: 'once' }),
      expect.objectContaining({ name: 'UnrecoverableError', message: 'stop' }),
    ]);
  });

  it('reports a failure BullMQ hands over with no job, as one attempt', async () => {
    const { reporter, worker } = await boot();
    worker.emit('failed', undefined, new Error('stalled'), 'active');
    expect(reporter.reports.map((report) => report.context?.tags)).toEqual([
      { 'queue.name': 'automation-runs', 'queue.job': 'unknown', 'queue.attempts': 1 },
    ]);
  });

  // What breaks this: reporting the worker's own error object. The error
  // tracker's wrapper around `process()` captured it already (that capture is
  // dropped), and the tracker skips an object it saw, so the job's one report
  // never left (OPPENHEIMER-API-5).
  it("reports a fresh error that keeps the failed one's name, message, stack and cause", async () => {
    const { reporter, worker } = await boot();
    const cause = new Error('provider overloaded');
    const error = Object.assign(new Error('summary failed', { cause }), { name: 'SummaryError' });

    worker.emit('failed', job(8, 8), error, 'active');

    const [report] = reporter.reports;
    expect(report?.error).not.toBe(error);
    expect(report?.error).toEqual(
      expect.objectContaining({
        name: 'SummaryError',
        message: 'summary failed',
        stack: error.stack,
        cause,
      }),
    );
  });
});
