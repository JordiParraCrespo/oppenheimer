/**
 * The lines pino-http itself writes for a request, with the shared options: a
 * failure the exception filter logged is not an error twice, and one it never
 * saw still is one.
 */
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { pinoHttp } from 'pino-http';
import { describe, expect, it } from 'vitest';
import {
  buildPinoHttpOptions,
  type LoggingOptions,
  recordErrorCode,
  recordFailureLogged,
} from '../pino-http-options';

const INFO = 30;
const WARN = 40;
const ERROR = 50;

/** Ends `res` as a socket that took every byte would. */
function finish(res: ServerResponse) {
  res.end();
  res.emit('finish');
}

/** Every line written for one request, answered by `answer`. */
function linesOf(answer: (res: ServerResponse) => void, options?: LoggingOptions, url = '/x?t=1') {
  const lines: Record<string, unknown>[] = [];
  const log = pinoHttp(buildPinoHttpOptions(options), {
    write: (line: string) => lines.push(JSON.parse(line)),
  });
  const req = Object.assign(new IncomingMessage(new Socket()), { method: 'GET', url });
  req.headers['x-correlation-id'] = 'request-1';
  const res = new ServerResponse(req);
  log(req, res);
  answer(res);
  return lines;
}

describe("a request's own line", () => {
  it('is the completion of a failure the filter logged, not a second error', () => {
    const lines = linesOf((res) => {
      recordErrorCode(res, 'X_020');
      recordFailureLogged(res);
      res.statusCode = 503;
      finish(res);
      res.emit('close');
    });

    expect(lines).toEqual([
      expect.objectContaining({
        level: INFO,
        msg: 'request completed',
        errorCode: 'X_020',
        req: expect.objectContaining({ id: 'request-1', method: 'GET', url: '/x' }),
        res: { statusCode: 503 },
        responseTime: expect.any(Number),
      }),
    ]);
    expect(lines[0]).not.toHaveProperty('err');
  });

  // Better Auth's routes and a probe that sets its own 503 never reach the filter.
  it('stays the error of a 5xx nothing else logged', () => {
    const lines = linesOf((res) => {
      res.statusCode = 503;
      finish(res);
    });

    expect(lines).toEqual([
      expect.objectContaining({
        level: ERROR,
        msg: 'request errored',
        err: expect.objectContaining({ message: 'failed with status code 503' }),
        res: { statusCode: 503 },
      }),
    ]);
  });

  it('is still an error when the response itself then fails: that is another failure', () => {
    const lines = linesOf((res) => {
      recordFailureLogged(res);
      res.statusCode = 500;
      res.emit('error', new Error('write after end'));
      res.emit('close');
    });

    expect(lines).toEqual([
      expect.objectContaining({
        level: ERROR,
        msg: 'request errored',
        err: expect.objectContaining({ message: 'write after end' }),
      }),
    ]);
  });

  it('says a logged failure was aborted when the connection closed before its answer', () => {
    const lines = linesOf((res) => {
      recordFailureLogged(res);
      res.statusCode = 500;
      res.emit('close');
    });

    expect(lines).toEqual([expect.objectContaining({ level: INFO, msg: 'request aborted' })]);
  });

  it('keeps the line of a quiet path whose failure the filter logged', () => {
    const lines = linesOf(
      (res) => {
        recordFailureLogged(res);
        res.statusCode = 500;
        finish(res);
      },
      { quietPaths: ['/x'] },
    );

    expect(lines).toEqual([expect.objectContaining({ level: INFO, res: { statusCode: 500 } })]);
  });

  it('is a warning for a refusal and info for a success', () => {
    const answered = (status: number) =>
      linesOf((res) => {
        res.statusCode = status;
        finish(res);
      }).map(({ level, msg }) => ({ level, msg }));

    expect(answered(404)).toEqual([{ level: WARN, msg: 'request completed' }]);
    expect(answered(200)).toEqual([{ level: INFO, msg: 'request completed' }]);
  });
});
