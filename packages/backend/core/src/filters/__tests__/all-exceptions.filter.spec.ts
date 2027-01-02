import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import {
  ConflictException,
  LOGGED_STACK_MAX,
  loggedStack,
  NotFoundException,
} from '@oppenheimer/backend-ddd/domain';
import { ErrorReporter } from '@oppenheimer/backend-error-reporting';
import { ZodValidationException, ZodValidationPipe } from 'nestjs-zod';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError, type ErrorDefinition } from '../../errors/app.error';
import { namedCatalogErrors } from '../../errors/named-catalog-errors';
import {
  DEFAULT_PROBLEM_TYPE,
  PROBLEM_JSON_CONTENT_TYPE,
  type ProblemDetails,
} from '../../errors/problem-details';
import { buildPinoHttpOptions } from '../../logging/pino-http-options';
import { AllExceptionsFilter } from '../all-exceptions.filter';

const USER_NOT_FOUND: ErrorDefinition = {
  code: 'USER_001',
  message: 'User not found',
  httpStatus: 404,
};

/** Captures what the filter wrote, the way express would receive it. */
function capture() {
  const json = vi.fn();
  const contentType = vi.fn().mockReturnValue({ json });
  const status = vi.fn().mockReturnValue({ contentType });
  const setHeader = vi.fn();
  const request = new IncomingMessage(new Socket());
  const response = Object.assign(new ServerResponse(request), { status, setHeader });
  const host = new ExecutionContextHost([{ originalUrl: '/api/v1/users/42' }, response]);

  return {
    host,
    request,
    status,
    contentType,
    setHeader,
    response,
    problem: () => json.mock.calls[0][0] as ProblemDetails,
  };
}

function handle(exception: unknown) {
  const recorder = capture();
  new AllExceptionsFilter().catch(exception, recorder.host);
  return recorder;
}

describe('AllExceptionsFilter', () => {
  // Without it a 404 for a route that does not exist and one for a row that
  // does not exist read alike in the request log.
  it("puts the problem's code on the request's log line", () => {
    const linePropsOf = ({ request, response }: ReturnType<typeof handle>) =>
      buildPinoHttpOptions().customProps?.(request, response);

    expect(linePropsOf(handle(new AppError(USER_NOT_FOUND)))).toEqual({
      errorCode: 'USER_001',
    });
    expect(linePropsOf(handle(new Error('boom')))).toEqual({});
  });

  it('tells the client when an upstream rate limit lifts, as Retry-After', () => {
    const limited: ErrorDefinition = { code: 'GITHUB_015', message: 'Slow down', httpStatus: 429 };
    const { status, setHeader, problem } = handle(
      new AppError(limited, { retryAfterSeconds: 41.2, extensions: { retryAfterSeconds: 41.2 } }),
    );

    expect(status).toHaveBeenCalledWith(429);
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '42');
    expect(problem()).toMatchObject({ retryAfterSeconds: 41.2 });
  });

  it('sends no Retry-After for an error that does not carry one', () => {
    expect(handle(new AppError(USER_NOT_FOUND)).setHeader).not.toHaveBeenCalled();
    // An extension of the same name is body data, not the header.
    expect(
      handle(new AppError(USER_NOT_FOUND, { extensions: { retryAfterSeconds: 9 } })).setHeader,
    ).not.toHaveBeenCalled();
  });

  it('serves problem documents as application/problem+json', () => {
    const { status, contentType, problem } = handle(new AppError(USER_NOT_FOUND));

    expect(status).toHaveBeenCalledWith(404);
    expect(contentType).toHaveBeenCalledWith(PROBLEM_JSON_CONTENT_TYPE);
    expect(problem().status).toBe(404);
  });

  it('renders a catalog error with its type, title and code', () => {
    const problem = handle(new AppError(USER_NOT_FOUND)).problem();

    expect(problem).toMatchObject({
      type: 'https://oppenheimer.dev/errors#user_001',
      title: 'User not found',
      status: 404,
      instance: '/api/v1/users/42',
      code: 'USER_001',
    });
    expect(problem.timestamp).toEqual(expect.any(String));
  });

  it('keeps the occurrence detail separate from the problem type title', () => {
    const problem = handle(
      new AppError(USER_NOT_FOUND, { detail: 'No user with id 42' }),
    ).problem();

    expect(problem.title).toBe('User not found');
    expect(problem.detail).toBe('No user with id 42');
  });

  it('does not let an extension overwrite a member the API owns', () => {
    const { status, problem } = handle(
      new AppError(USER_NOT_FOUND, {
        extensions: {
          status: 200,
          title: 'Nothing to see here',
          code: 'NOT_MY_CODE',
          correlationId: 'spoofed',
          retryAfter: 30,
        },
      }),
    );

    expect(status).toHaveBeenCalledWith(404);
    expect(problem()).toMatchObject({
      status: 404,
      title: 'User not found',
      code: 'USER_001',
      retryAfter: 30,
    });
    expect(problem().correlationId).not.toBe('spoofed');
  });

  it('lists every rejected field in invalidParams for a validation failure', () => {
    const schema = z.object({
      email: z.string().email(),
      age: z.number().min(18),
    });
    const result = schema.safeParse({ email: 'nope', age: 12 });
    if (result.success) throw new Error('expected the schema to reject this input');
    const problem = handle(new ZodValidationException(result.error)).problem();

    expect(problem.status).toBe(400);
    expect(problem.code).toBe('VALIDATION_FAILED');
    expect(problem.invalidParams).toEqual([
      { name: 'email', reason: expect.any(String) },
      { name: 'age', reason: expect.any(String) },
    ]);
  });

  // The pipe wraps every throw of a parse, so a broken `transform` would read
  // as the client's fault, or crash the filter looking for its issues.
  it('answers 500, not 400, when a schema throws instead of refusing', () => {
    const broken = z.string().transform((): string => {
      throw new TypeError('secret detail');
    });
    const thrown = (() => {
      try {
        return new ZodValidationPipe(broken).transform('x', { type: 'body' });
      } catch (error) {
        return error;
      }
    })();
    const problem = handle(thrown).problem();

    expect(problem.status).toBe(500);
    expect(problem.code).toBeUndefined();
    expect(JSON.stringify(problem)).not.toContain('secret detail');
  });

  it('gives a framework exception the status phrase as its title', () => {
    const problem = handle(new ForbiddenException('Not your token')).problem();

    expect(problem).toMatchObject({
      type: 'about:blank',
      title: 'Forbidden',
      status: 403,
      detail: 'Not your token',
    });
  });

  it('flattens the array of messages a class-validator failure carries', () => {
    const problem = handle(new BadRequestException(['name required', 'scopes required'])).problem();

    expect(problem.detail).toBe('name required; scopes required');
    expect(problem.invalidParams).toHaveLength(2);
  });

  it('surfaces a domain NotFoundException as a 404 rather than a 500', () => {
    const problem = handle(new NotFoundException('Aggregate is gone')).problem();

    expect(problem).toMatchObject({
      status: 404,
      code: 'GENERIC.NOT_FOUND',
      detail: 'Aggregate is gone',
      type: 'https://oppenheimer.dev/errors#generic_not_found',
    });
  });

  it('surfaces a domain ConflictException as a 409', () => {
    expect(handle(new ConflictException('Already exists')).problem().status).toBe(409);
  });

  it('never leaks the message of an unexpected failure', () => {
    const problem = handle(new Error('connection string: postgres://user:hunter2@db')).problem();

    expect(problem.status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(problem.title).toBe('Internal Server Error');
    expect(JSON.stringify(problem)).not.toContain('hunter2');
  });

  // body-parser's errors, as `http-errors` builds them: a request refused before
  // any controller ran. Nest maps only its `SyntaxError`; the rest arrive here.
  const bodyParserError = (status: number, message: string) =>
    Object.assign(new Error(message), { status, statusCode: status, expose: status < 500 });

  it('keeps the status of a client error body-parser raised, rather than a 500', () => {
    // Regression: a webhook past the JSON limit answered 500 and was reported.
    const problem = handle(bodyParserError(413, 'request entity too large')).problem();

    expect(problem.status).toBe(413);
    expect(problem.title).toBe('Payload Too Large');
    expect(problem.detail).toBe('request entity too large');
  });

  it('trusts no status on an error that is not an http-errors error marked safe to show', () => {
    const notExposed = bodyParserError(404, 'postgres://user:hunter2@db');
    notExposed.expose = false;
    const unshaped = Object.assign(new Error('postgres://user:hunter2@db'), {
      status: 404,
      expose: true,
    });

    for (const exception of [notExposed, unshaped]) {
      const problem = handle(exception).problem();
      expect(problem.status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(JSON.stringify(problem)).not.toContain('hunter2');
    }
  });

  it('gives a bare HttpException no code — a code requires a catalog entry', () => {
    // Only curated catalog codes are part of the public contract, so the filter
    // never lifts one off an arbitrary exception body.
    const problem = handle(
      new HttpException({ message: 'Organization slug already taken', code: 'SLUG_TAKEN' }, 409),
    ).problem();

    expect(problem.status).toBe(409);
    expect(problem.title).toBe('Conflict');
    expect(problem.detail).toBe('Organization slug already taken');
    expect(problem.code).toBeUndefined();
    expect(problem.type).toBe(DEFAULT_PROBLEM_TYPE);
  });

  it('keeps a 5xx status but not its message', () => {
    const problem = handle(new HttpException('upstream said hunter2', 502)).problem();

    // The status is the caller's business (a readiness probe reads 503 vs 500);
    // the message is not.
    expect(problem.status).toBe(502);
    expect(problem.title).toBe('Bad Gateway');
    expect(JSON.stringify(problem)).not.toContain('hunter2');
  });

  it('still hands back the curated message of a 5xx catalog error', () => {
    const problem = handle(
      new AppError({
        code: 'HOSTS_004',
        message: 'Hosts are not configured on this server',
        httpStatus: 503,
      }),
    ).problem();

    expect(problem).toMatchObject({
      status: 503,
      title: 'Hosts are not configured on this server',
      code: 'HOSTS_004',
    });
  });

  // Without it the log says a vendor did not answer, and never whether the deadline or the connection ended it.
  it('logs what caused a 5xx under its own stack, and never tells the client', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const looped = new Error('socket closed');
    looped.cause = looped;
    const { problem } = handle(
      new AppError(
        { code: 'VENDOR_001', message: 'The vendor did not answer', httpStatus: 502 },
        { cause: new Error('terminated', { cause: looped }) },
      ),
    );

    const [, stack] = logged.mock.calls[0];
    logged.mockRestore();
    expect(stack).toContain('The vendor did not answer');
    expect(stack).toContain('Caused by: Error: terminated');
    expect(stack).toContain('Caused by: Error: socket closed');
    // `looped` is its own cause, and is logged once.
    expect(stack.split('Caused by:')).toHaveLength(3);
    expect(JSON.stringify(problem())).not.toMatch(/terminated|socket closed/);
  });

  // What breaks this: a merge GitHub refuses, whose reason is then nowhere, neither in the answer nor in the log.
  it.each([
    [409, 'warn'],
    [502, 'error'],
  ] as const)(
    'logs what a system said when it refused the call behind a %i, and never tells the client',
    (httpStatus, level) => {
      const logged = vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
      const { problem } = handle(
        new AppError(
          { code: 'VENDOR_002', message: 'The vendor refused', httpStatus },
          { upstreamMessage: 'Required status check "build" is expected' },
        ),
      );

      const [line] = logged.mock.calls[0];
      logged.mockRestore();
      expect(line).toMatchObject({
        errorCode: 'VENDOR_002',
        said: 'Required status check "build" is expected',
      });
      expect(JSON.stringify(problem())).not.toContain('Required status check');
    },
  );

  // What breaks this: a cause logged as thrown, where Postgres quotes the value it refused.
  it('keeps what a cause quotes out of the log, and bounds a chain of any size', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const refused = Object.assign(new Error('invalid input syntax for type uuid: "PRIVATE"'), {
      code: '22P02',
      severity: 'ERROR',
    });
    const huge = () => new Error('x'.repeat(200_000));
    const definition = { code: 'VENDOR_001', message: 'The vendor failed', httpStatus: 502 };
    const chain = [huge(), huge(), huge(), huge(), new Error('too deep')];
    chain.slice(1).forEach((cause, index) => {
      chain[index].cause = cause;
    });
    const wrapper = new Error(`could not save: ${refused.message}`, { cause: refused });
    handle(new AppError(definition, { cause: wrapper }));
    handle(refused);
    handle(new AppError(definition, { cause: chain[0] }));

    const stacks = logged.mock.calls.map(([, stack]) => String(stack));
    logged.mockRestore();
    expect(stacks).toHaveLength(3);
    expect(stacks.join()).not.toContain('PRIVATE');
    expect(stacks[0]).toContain('Caused by: Error: database error 22P02');
    expect(stacks[1]).toContain('database error 22P02');
    // What the logger keeps of a stack: past it, the last causes would be cut off.
    expect(stacks[2].length).toBeLessThanOrEqual(LOGGED_STACK_MAX);
    expect(stacks[2].split('Caused by:')).toHaveLength(4);
    expect(stacks[2]).not.toContain('too deep');
  });

  // What breaks this: a long stack taking the whole limit, so the logger cuts the causes off.
  it('gives an error and its causes an equal share of what the logger keeps', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const deep = (message: string, cause?: Error) => {
      const error = new Error(message, { cause });
      error.stack = `Error: ${message}${'\n    at step (/srv/app.js:1:1)'.repeat(1_000)}`;
      return error;
    };
    handle(deep('outer', deep('first', deep('second', deep('third')))));

    const stack = String(logged.mock.calls[0][1]);
    logged.mockRestore();
    expect(stack.length).toBeLessThanOrEqual(LOGGED_STACK_MAX);
    expect(stack.match(/^(Caused by: )?Error: \w+$/gm)).toEqual([
      'Error: outer',
      'Caused by: Error: first',
      'Caused by: Error: second',
      'Caused by: Error: third',
    ]);
  });

  it('answers the request though reading the cause throws', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const broken = Object.defineProperty(new Error('boom'), 'cause', {
      get: () => {
        throw new Error('again');
      },
    });
    const { problem } = handle(broken);
    logged.mockRestore();
    expect(problem().status).toBe(500);
  });

  it('points type URIs at the configured error reference', () => {
    const configService = new ConfigService({
      'app.errorTypeBaseUrl': 'https://errors.acme.test/catalog',
    });
    const recorder = capture();

    new AllExceptionsFilter(configService).catch(new AppError(USER_NOT_FOUND), recorder.host);

    expect(recorder.problem().type).toBe('https://errors.acme.test/catalog#user_001');
  });

  // Regression: a 5xx nobody hears about, or every 4xx paging someone.
  describe('reporting', () => {
    class RecordingReporter extends ErrorReporter {
      readonly enabled = true;
      readonly reports: { error: unknown; context: unknown }[] = [];
      capture(error: unknown, context?: unknown): string {
        this.reports.push({ error, context });
        return 'event-id';
      }
      async flush(): Promise<boolean> {
        return true;
      }
    }

    function report(exception: unknown) {
      const reporter = new RecordingReporter();
      const json = vi.fn();
      const host = new ExecutionContextHost([
        {
          originalUrl: '/api/v1/bots/b1/messages',
          method: 'POST',
          route: { path: '/api/v1/bots/:id/messages' },
          user: { id: 'u1' },
          session: { activeOrganizationId: 'w1' },
        },
        { status: () => ({ contentType: () => ({ json }) }), setHeader: vi.fn() },
      ]);
      new AllExceptionsFilter(undefined, reporter).catch(exception, host);
      return reporter.reports;
    }

    it('reports an unforeseen error as an error, with the route and who it happened to', () => {
      const boom = new Error('boom');
      expect(report(boom)).toEqual([
        {
          error: boom,
          context: {
            level: 'error',
            tags: {
              'http.method': 'POST',
              'http.route': '/api/v1/bots/:id/messages',
              'http.status_code': 500,
              'error.code': undefined,
            },
            fingerprint: undefined,
            userId: 'u1',
            workspaceId: 'w1',
          },
        },
      ]);
    });

    it('reports a curated 5xx as a warning grouped by its code', () => {
      const down: ErrorDefinition = {
        code: 'GITHUB_020',
        message: 'GitHub is down',
        httpStatus: 503,
      };
      const [only] = report(new AppError(down));
      expect(only?.context).toMatchObject({
        level: 'warning',
        fingerprint: ['app-error', 'GITHUB_020'],
        tags: { 'error.code': 'GITHUB_020', 'http.status_code': 503 },
      });
    });

    // Nobody here can act on a person's own machine being offline, so the entry
    // says so; one occurrence of a code that has other causes says it in the throw.
    it('logs a 5xx marked as not reported, and reports nothing', () => {
      const offline: ErrorDefinition = {
        code: 'HOST_001',
        message: 'The host is offline',
        httpStatus: 503,
      };
      const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      expect(report(new AppError({ ...offline, reported: false }))).toEqual([]);
      expect(report(new AppError(offline, { reported: false }))).toEqual([]);
      expect(logged).toHaveBeenCalledTimes(2);
      logged.mockRestore();
    });

    it('reports nothing below 500', () => {
      expect(report(new AppError(USER_NOT_FOUND))).toEqual([]);
      expect(report(new BadRequestException('nope'))).toEqual([]);
      expect(report(bodyParserError(413, 'request entity too large'))).toEqual([]);
    });
  });

  describe('what a request answered with an error logs', () => {
    function logged(exception: unknown, request: object) {
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const host = new ExecutionContextHost([request, capture().response]);
      new AllExceptionsFilter().catch(exception, host);
      const calls = [...error.mock.calls];
      error.mockRestore();
      return calls;
    }

    it('names a 5xx once by its route, never the URL: its token and query are credentials', () => {
      const boom = new Error('boom');
      expect(
        logged(boom, {
          method: 'POST',
          originalUrl: '/api/v1/hooks/s3cret-token?code=s3cret-code',
          route: { path: '/api/v1/hooks/:token' },
        }),
      ).toStrictEqual([
        [
          {
            message: 'A request failed',
            status: 500,
            method: 'POST',
            route: '/api/v1/hooks/:token',
          },
          boom.stack,
        ],
      ]);
    });

    it('keeps the value a database error quotes out of the stack', () => {
      const refused = Object.assign(
        new Error('invalid input syntax for type uuid: "payroll for Ana"'),
        { name: 'QueryFailedError', code: '22P02', severity: 'ERROR' },
      );
      const [[, stack]] = logged(refused, { method: 'GET' });
      expect(stack).toMatch(/^QueryFailedError: database error 22P02\n\s+at /);
      expect(stack).not.toContain('payroll for Ana');
    });

    it('logs a named catalog error by its class and own words, not what its causes quote', () => {
      const down: ErrorDefinition = { code: 'X_020', message: 'X is down', httpStatus: 503 };
      const { DOWN } = namedCatalogErrors('X', { DOWN: down }).classes;
      const refused = Object.assign(new Error('bad value: "payroll for Ana"'), {
        code: '22P02',
        severity: 'ERROR',
      });
      const failed = new DOWN({
        cause: new Error(`not saved: ${refused.message}`, { cause: refused }),
      });

      const [[record, stack]] = logged(failed, { method: 'GET' });
      expect(record).toMatchObject({ status: 503, errorCode: 'X_020' });
      expect(stack).toMatch(/^XDownError: X is down\n\s+at /);
      expect(stack.split('\nCaused by: ')).toEqual([
        failed.stack,
        loggedStack(failed.cause),
        loggedStack(refused),
      ]);
      expect(loggedStack(failed.cause)).toMatch(/^Error: database error 22P02\n\s+at /);
      expect(stack).not.toContain('payroll');
    });

    it('answers a request that failed on a value nothing can read', () => {
      expect(logged(Object.create(null), { method: 'GET' })).toEqual([
        [expect.objectContaining({ message: 'A request failed', status: 500 }), 'unreadable error'],
      ]);
    });

    it('carries the code of a curated 5xx, and no route when none matched', () => {
      const down: ErrorDefinition = { code: 'X_020', message: 'X is down', httpStatus: 503 };
      const [[record]] = logged(new AppError(down), { method: 'GET', originalUrl: '/api/x?t=1' });
      expect(record).toStrictEqual({
        message: 'A request failed',
        status: 503,
        method: 'GET',
        errorCode: 'X_020',
      });
    });

    // Writing a document then throws, and Nest hands that throw back to the
    // filter: one failure was logged and reported twice.
    it('cuts off a response already under way instead of throwing over it', () => {
      const { host, response, status } = capture();
      vi.spyOn(response, 'headersSent', 'get').mockReturnValue(true);
      const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

      new AllExceptionsFilter().catch(new Error('source lost'), host);

      expect(error).toHaveBeenCalledTimes(1);
      error.mockRestore();
      expect(response.destroyed).toBe(true);
      expect(response.statusCode).toBe(500);
      expect(status).not.toHaveBeenCalled();
    });

    it('says nothing below 500: the request’s own line has the status', () => {
      expect(logged(new AppError(USER_NOT_FOUND), { originalUrl: '/api/v1/users/42' })).toEqual([]);
    });
  });
});
