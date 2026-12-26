import 'reflect-metadata';
import { runInNewContext } from 'node:vm';
import { Test } from '@nestjs/testing';
import { RequestContextService } from '@oppenheimer/backend-ddd/domain';
import * as Sentry from '@sentry/nestjs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ErrorReporter } from '../error-reporter.service';
import { ErrorReportingModule } from '../error-reporting.module';
import { initErrorReporting } from '../init-error-reporting';

interface SentEvent {
  level?: string;
  tags?: Record<string, string>;
  user?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  fingerprint?: string[];
  exception?: {
    values?: {
      type?: string;
      value?: string;
      mechanism?: { type?: string };
      stacktrace?: { frames?: { filename?: string; function?: string }[] };
    }[];
  };
}

/** What left the process: the events of every envelope the client built. */
const sent: SentEvent[] = [];

/**
 * Events leave in whatever order the SDK finishes them, not the order captured.
 * An event lists the causes first and the error itself last.
 */
const sentFor = (name: string) =>
  sent.find((event) => event.exception?.values?.at(-1)?.type === name);

/** An error told apart by its name: what it says is withheld from what is sent. */
const named = (name: string, message = 'x', cause?: unknown) =>
  Object.assign(new Error(message, { cause }), { name });

// Regression: a report without the correlation id (nothing ties it to the
// logs), with one report's tags leaking into the next, or with a secret.
describe('ErrorReportingModule with a DSN', () => {
  let reporter: ErrorReporter;

  beforeAll(async () => {
    // Port 9 refuses at once: nothing is sent anywhere, the envelope is read before.
    initErrorReporting({ dsn: 'http://public@127.0.0.1:9/1', environment: 'test', service: 'api' });
    Sentry.getClient()?.on('beforeEnvelope', (envelope) => {
      for (const [header, body] of envelope[1]) {
        if ((header as { type?: string }).type === 'event') sent.push(body as SentEvent);
      }
    });
    const moduleRef = await Test.createTestingModule({
      imports: [ErrorReportingModule.forRoot()],
    }).compile();
    reporter = moduleRef.get(ErrorReporter);
  });

  afterAll(async () => {
    await Sentry.close(100);
  });

  it('reports through Sentry, tagged and scoped to the one report', async () => {
    expect(reporter.enabled).toBe(true);

    RequestContextService.run({ correlationId: 'corr-1' }, () =>
      reporter.capture(named('Boom'), {
        level: 'warning',
        tags: { queue: 'bot-turns', attempt: 3, skipped: undefined },
        extra: { jobId: 'j1', apiKey: 'k' },
        fingerprint: ['queue', 'bot-turns'],
        userId: 'u1',
        workspaceId: 'w1',
      }),
    );
    reporter.capture(named('Second'));
    await reporter.flush(500);

    expect(sent).toHaveLength(2);
    const first = sentFor('Boom');
    const second = sentFor('Second');
    expect(first?.level).toBe('warning');
    expect(first?.tags).toMatchObject({
      service: 'api',
      correlation_id: 'corr-1',
      workspace_id: 'w1',
      queue: 'bot-turns',
      attempt: 3,
    });
    expect(first?.tags).not.toHaveProperty('skipped');
    expect(first?.user).toEqual({ id: 'u1' });
    expect(first?.extra).toEqual({ jobId: 'j1', apiKey: '[redacted]' });
    expect(first?.fingerprint).toEqual(['queue', 'bot-turns']);

    expect(second?.level).toBe('error');
    expect(second?.tags).not.toHaveProperty('queue');
    expect(second?.user).toBeUndefined();
  });

  // Regression (OPPENHEIMER-API-5): Sentry's wrapper around every
  // `@Processor` reported each attempt of a retried job as an unhandled
  // issue. This is the call that wrapper makes. The SDK also skips a second
  // capture of an object it saw, so the job's final report is made with a
  // fresh error (`JobFailureMapper.toReportedError` in the API).
  it("sends none of Sentry's own captures of a job's attempts, and the job's final report", async () => {
    sent.length = 0;
    const attempt = new Error('attempt that the queue retried');
    Sentry.captureException(attempt, {
      mechanism: { handled: false, type: 'auto.queue.nestjs.bullmq' },
    });
    const last = named('LastAttempt');
    Sentry.captureException(last, {
      mechanism: { handled: false, type: 'auto.queue.nestjs.bullmq' },
    });
    reporter.capture(last);
    const reported = Object.assign(named(last.name), { stack: last.stack });
    reporter.capture(reported, { fingerprint: ['queue-job-failed', 'bot-summaries'] });
    await reporter.flush(500);

    expect(sent).toHaveLength(1);
    expect(sentFor('LastAttempt')?.fingerprint).toEqual(['queue-job-failed', 'bot-summaries']);
  });

  // Regression: a prompt or a key in an error's message or its cause's, read by
  // the SDK into the exception, a frame of the stack, an extra or a breadcrumb.
  it('sends nothing an error, its cause or a thrown object says', async () => {
    sent.length = 0;
    // Joined here: the SDK sends the source around a frame, and this file is one.
    const secret = ['private', 'plan'].join('-');
    const text = `Summarise this.\nLook at my ${secret}\nkey ${secret}`;
    Sentry.addBreadcrumb({ message: text, data: { reason: text } });
    reporter.capture(named('Quoting', text, new TypeError(text)));
    reporter.capture({ prompt: text });
    await reporter.flush(500);

    expect(sent).toHaveLength(2);
    expect(JSON.stringify(sent)).not.toContain(secret);
    const chain = sentFor('Quoting')?.exception?.values;
    expect(chain?.map(({ type }) => type)).toEqual(['TypeError', 'Quoting']);
    expect(JSON.stringify(chain)).toContain('sentry-error-reporter.spec.ts');
  });

  // Regression: a message holding a pasted stack or a path, whose lines the SDK
  // reads as frames, opening the file each one names.
  it.each([
    ['in its middle', (line: string) => `failed:\n${line}\nthe end`],
    ['at its end', (line: string) => `failed:\n${line}`],
  ])('sends no frame quoted %s, by the error or by its cause', async (_where, messageOf) => {
    sent.length = 0;
    const secret = ['private', 'plan'].join('-');
    const text = messageOf(
      [
        `look at /srv/${secret}:10:5`,
        `    at my ${secret} (/srv/x.js:2:01)`,
        `    at read (${__filename}:1:1)`,
      ].join('\n'),
    );
    reporter.capture(named('Pasted', text, new TypeError(text)));
    await reporter.flush(500);

    expect(JSON.stringify(sent)).not.toContain(secret);
    const chain = sentFor('Pasted')?.exception?.values ?? [];
    expect(chain).toHaveLength(2);
    for (const { stacktrace } of chain) {
      const frames = stacktrace?.frames ?? [];
      expect(frames.some(({ filename }) => filename === __filename)).toBe(true);
      expect(frames.some(({ function: name }) => name === 'read')).toBe(false);
    }
  });

  // Regression: what the SDK turns into an exception itself, which no error's
  // `message` in this process gives away.
  it.each<[string, (text: string) => unknown]>([
    ['a thrown string', (text) => text],
    ['an error held in an object', (text) => ({ err: new Error(text) })],
    ['an error of another realm', (text) => runInNewContext('new Error(text)', { text })],
  ])('sends no frame quoted at the end of %s', async (_what, thrown) => {
    sent.length = 0;
    const secret = ['private', 'plan'].join('-');
    reporter.capture(thrown(`failed:\n    at ${secret} (${__filename}:5:3:4)`));
    reporter.capture(thrown(`failed:\n    at ${secret} (${__filename}:5:3)`));
    reporter.capture(thrown(`failed:\n    at ${secret} (${__filename}:5:(error: 3))`));
    await reporter.flush(500);

    expect(sent).toHaveLength(3);
    expect(JSON.stringify(sent)).not.toContain(secret);
  });

  // Regression: a library's message that is no string made the scrubber throw,
  // and Sentry got that failure in place of the error and its cause.
  it('reports an error whose message, or whose cause’s, is not a string', async () => {
    sent.length = 0;
    const odd = (name: string) =>
      Object.assign(named(name), { message: { detail: ['private', 'plan'].join('-') } });
    reporter.capture(odd('Odd'));
    reporter.capture(named('Wrapping', 'x', odd('OddCause')));
    await reporter.flush(500);

    expect(sent.map((event) => event.exception?.values?.map(({ type }) => type))).toEqual([
      ['Odd'],
      ['OddCause', 'Wrapping'],
    ]);
    expect(JSON.stringify(sent)).not.toContain(['private', 'plan'].join('-'));
  });

  // Regression: the stack keeps the message an error was made with, so one
  // reworded since quotes nothing that would give its old lines away.
  it('sends no frame out of a message that was replaced', async () => {
    sent.length = 0;
    const secret = ['private', 'plan'].join('-');
    const error = named('Reworded', `failed:\n    at x (/srv/${secret}.js:2:1)\nthe end`);
    error.message = 'failed';
    reporter.capture(error);
    await reporter.flush(500);

    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain(secret);
  });
});
