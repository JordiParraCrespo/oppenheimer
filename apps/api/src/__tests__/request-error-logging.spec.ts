/**
 * What the API logs for a request, through Nest's real router with the logger,
 * the filter and the middleware `AppModule` mounts: a failed request is one
 * error line and one completion line under one correlation id, and what the
 * client reads does not change with it. Read back from the file a log shipper
 * tails, since that is what an alert counts.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import {
  ConsoleLogger,
  Controller,
  ForbiddenException,
  Get,
  type INestApplication,
  type MiddlewareConsumer,
  Module,
  Logger as NestLogger,
  type NestModule,
  Param,
  Res,
  Sse,
  StreamableFile,
} from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import {
  AllExceptionsFilter,
  AppError,
  LoggingModule,
  RequestContextMiddleware,
} from '@oppenheimer/backend-core';
import { ErrorReporter } from '@oppenheimer/backend-error-reporting';
import { Logger } from 'nestjs-pino';
import { type Observable, of, throwError } from 'rxjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const INFO = 30;
const WARN = 40;
const ERROR = 50;

const VENDOR_DOWN = { code: 'VENDOR_001', message: 'The vendor is down', httpStatus: 503 };

@Controller('answers')
class FakeAnswersController {
  @Get('ok')
  ok(): object {
    return { data: [] };
  }

  @Get('refused')
  refused(): void {
    throw new ForbiddenException('Not yours');
  }

  @Get('defect/:token')
  defect(@Param('token') _token: string): void {
    const refused = Object.assign(new Error('invalid input syntax: "payroll for Ana"'), {
      code: '22P02',
      severity: 'ERROR',
    });
    throw new Error('boom', { cause: refused });
  }

  @Get('vendor-down')
  vendorDown(): void {
    throw new AppError(VENDOR_DOWN, { cause: new Error('socket closed') });
  }

  /** As the readiness probe answers: a 503 it chose, nothing thrown. */
  @Get('not-ready')
  notReady(@Res({ passthrough: true }) response: ServerResponse): object {
    response.statusCode = 503;
    return { status: 'error' };
  }

  @Get('file')
  file(): StreamableFile {
    return new StreamableFile(Readable.from([Buffer.from('bytes')]));
  }

  @Sse('events')
  events(): Observable<object> {
    return of({ data: 'one' });
  }

  @Sse('events-failed')
  eventsFailed(): Observable<object> {
    return throwError(() => new Error('no events'));
  }

  /** A handler that streams by hand and fails once the headers are out. */
  @Get('cut-short')
  async cutShort(@Res() response: ServerResponse): Promise<void> {
    await new Promise((written) => response.write('first', written));
    throw new Error('source lost');
  }
}

class RecordingReporter extends ErrorReporter {
  readonly enabled = true;
  readonly reported: unknown[] = [];
  capture(error: unknown): string {
    this.reported.push(error);
    return 'event-id';
  }
  async flush(): Promise<boolean> {
    return true;
  }
}

const reporter = new RecordingReporter();

interface LogLine {
  level: number;
  msg: string;
  req?: { id: string; method: string; url: string };
  res?: { statusCode: number };
  err?: { stack: string };
  [field: string]: unknown;
}

// The log's worker thread loads its target before the first line is written.
describe('what a request logs, through Nest routing', { timeout: 30_000 }, () => {
  let app: INestApplication;
  let url: string;
  let dir: string;
  let file: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'request-log-'));
    file = join(dir, 'api.log');

    @Module({
      imports: [LoggingModule.forRootAsync({ useFactory: () => ({ file }) })],
      controllers: [FakeAnswersController],
      providers: [
        { provide: ErrorReporter, useValue: reporter },
        { provide: APP_FILTER, useClass: AllExceptionsFilter },
      ],
    })
    class FakeAppModule implements NestModule {
      configure(consumer: MiddlewareConsumer) {
        consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
      }
    }

    const moduleRef = await Test.createTestingModule({ imports: [FakeAppModule] }).compile();
    app = moduleRef.createNestApplication({ bufferLogs: true });
    app.useLogger(app.get(Logger));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterAll(async () => {
    await app?.close();
    // `useLogger` is process-wide, and other specs share this worker.
    NestLogger.overrideLogger(new ConsoleLogger());
    await rm(dir, { recursive: true, force: true });
  });

  /**
   * One request, and every line logged under its correlation id. The request's
   * own line is written last, so once it is in the file the others are too.
   */
  async function ask(path: string) {
    const id = `ask-${path.replace(/[^a-z]/g, '-')}`;
    reporter.reported.length = 0;
    const response = await fetch(`${url}/answers/${path}`, { headers: { 'x-correlation-id': id } });
    const body = await response.text().catch(() => 'cut');
    const lines = await vi.waitFor(
      async () => {
        const written = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
        const own = written
          .map((line): LogLine => JSON.parse(line))
          .filter((line) => line.req?.id === id);
        expect(own.some((line) => line.res)).toBe(true);
        return own;
      },
      { timeout: 25_000 },
    );
    return {
      response,
      body,
      raw: JSON.stringify(lines),
      lines,
      errors: lines.filter((line) => line.level >= ERROR),
      completions: lines.filter((line) => line.res),
      reported: [...reporter.reported],
    };
  }

  it('logs a defect as one error with its causes, and one completion', async () => {
    const { response, body, raw, lines, errors, completions, reported } =
      await ask('defect/abc?code=s3cret');

    expect(lines).toHaveLength(2);
    expect(errors).toEqual([
      expect.objectContaining({
        msg: 'A request failed',
        status: 500,
        route: '/answers/defect/:token',
        correlationId: 'ask-defect-abc-code-s-cret',
      }),
    ]);
    expect(errors[0].err?.stack).toMatch(/^Error: boom\n/);
    expect(errors[0].err?.stack).toContain('Caused by: Error: database error 22P02');
    expect(completions).toEqual([
      expect.objectContaining({
        level: INFO,
        msg: 'request completed',
        res: { statusCode: 500 },
        responseTime: expect.any(Number),
      }),
    ]);
    expect(completions[0]).not.toHaveProperty('err');
    expect(raw).not.toMatch(/payroll|s3cret/);
    expect(reported).toHaveLength(1);

    expect(response.status).toBe(500);
    expect(response.headers.get('content-type')).toContain('application/problem+json');
    expect(JSON.parse(body)).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      detail: 'An unexpected error occurred. Quote the correlation id when reporting it.',
      instance: '/answers/defect/abc?code=s3cret',
      correlationId: 'ask-defect-abc-code-s-cret',
      timestamp: expect.any(String),
    });
  });

  it('logs a curated 5xx once, its code on both lines', async () => {
    const { response, errors, completions, reported } = await ask('vendor-down');

    expect(response.status).toBe(503);
    expect(errors).toEqual([
      expect.objectContaining({ msg: 'A request failed', errorCode: 'VENDOR_001' }),
    ]);
    expect(errors[0].err?.stack).toContain('Caused by: Error: socket closed');
    expect(completions).toEqual([
      expect.objectContaining({ level: INFO, errorCode: 'VENDOR_001', res: { statusCode: 503 } }),
    ]);
    expect(reported).toHaveLength(1);
  });

  it('keeps a 5xx a handler answered itself as the error it is', async () => {
    const { lines, reported } = await ask('not-ready');

    expect(lines).toEqual([
      expect.objectContaining({ level: ERROR, msg: 'request errored', res: { statusCode: 503 } }),
    ]);
    expect(reported).toEqual([]);
  });

  it('logs a refusal as one warning and a success as one info', async () => {
    const refused = await ask('refused');
    const missing = await ask('nowhere');
    const ok = await ask('ok');

    expect(refused.lines).toEqual([
      expect.objectContaining({ level: WARN, res: { statusCode: 403 } }),
    ]);
    expect(missing.lines).toEqual([
      expect.objectContaining({ level: WARN, res: { statusCode: 404 } }),
    ]);
    expect(ok.lines).toEqual([expect.objectContaining({ level: INFO, res: { statusCode: 200 } })]);
    expect([...refused.reported, ...missing.reported]).toEqual([]);
  });

  it('logs a stream that ended well as one info', async () => {
    const download = await ask('file');
    const events = await ask('events');

    expect(download.body).toBe('bytes');
    expect(download.lines).toEqual([expect.objectContaining({ level: INFO })]);
    expect(events.body).toContain('data: one');
    expect(events.lines).toEqual([expect.objectContaining({ level: INFO })]);
  });

  it('logs a stream that failed before its headers as one error', async () => {
    const { response, errors, completions } = await ask('events-failed');

    expect(response.status).toBe(500);
    expect(errors).toEqual([expect.objectContaining({ msg: 'A request failed' })]);
    expect(completions).toEqual([expect.objectContaining({ level: INFO })]);
  });

  it('logs a stream cut short after its headers as one error', async () => {
    const { response, body, errors, completions, reported } = await ask('cut-short');

    // The client is told by the connection: its status was sent already.
    expect(response.status).toBe(200);
    expect(body).toBe('cut');
    expect(errors).toEqual([expect.objectContaining({ msg: 'A request failed', status: 500 })]);
    expect(errors[0].err?.stack).toContain('source lost');
    expect(completions).toEqual([
      expect.objectContaining({ level: INFO, msg: 'request aborted', res: { statusCode: 500 } }),
    ]);
    expect(reported).toHaveLength(1);
  });
});
