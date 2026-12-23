/**
 * The whole problem document each kind of failure becomes, member by member,
 * through the filter a client's request reaches and the public
 * `toProblemDetails`. A member added, dropped or renamed fails here; what the
 * filter logs, reports and does to the connection is `all-exceptions.filter.spec.ts`.
 */
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import {
  BadRequestException,
  HttpException,
  Logger,
  NotFoundException as RouteNotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import {
  ArgumentInvalidException,
  ConflictException,
  ExceptionBase,
  RequestContextService,
} from '@oppenheimer/backend-ddd/domain';
import { ZodValidationException } from 'nestjs-zod';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { AppError, type ErrorDefinition } from '../../errors/app.error';
import type { ProblemDetails } from '../../errors/problem-details';
import { AllExceptionsFilter } from '../all-exceptions.filter';

const NOW = '2026-01-02T03:04:05.678Z';
const INSTANCE = '/api/v1/things?page=2';
const CORRELATION_ID = 'corr-1';
const INTERNAL_DETAIL = 'An unexpected error occurred. Quote the correlation id when reporting it.';

const NOT_FOUND: ErrorDefinition = { code: 'THING_001', message: 'No such thing', httpStatus: 404 };
const LIMITED: ErrorDefinition = { code: 'THING_002', message: 'Slow down', httpStatus: 429 };
const DOWN: ErrorDefinition = { code: 'THING_003', message: 'Vendor is down', httpStatus: 503 };
const DOCUMENTED_ELSEWHERE: ErrorDefinition = {
  ...NOT_FOUND,
  type: 'https://vendor.test/problems/gone',
};

/** A domain failure that claims a server status, whose message is then not safe to show. */
class BrokenInvariantException extends ExceptionBase {
  readonly code = 'THING.BROKEN';
  override readonly httpStatus = 500;
}

function refusedBy(schema: z.ZodType, input: unknown): ZodValidationException {
  const result = schema.safeParse(input);
  if (result.success) throw new Error('expected the schema to refuse this input');
  return new ZodValidationException(result.error);
}

const httpError = (status: number, expose: boolean) =>
  Object.assign(new Error('said by the middleware'), { status, statusCode: status, expose });

const internal = (status = 500, title = 'Internal Server Error') => ({
  type: 'about:blank',
  title,
  status,
  detail: INTERNAL_DETAIL,
});

const validation = (invalidParams: { name: string; reason: string }[]) => ({
  type: 'https://oppenheimer.dev/errors#validation_failed',
  title: 'Validation failed',
  status: 400,
  detail: 'The request body or query string did not match the expected schema.',
  code: 'VALIDATION_FAILED',
  invalidParams,
});

const says = (reason: string) => ({ error: reason });
const order = z.object({
  lines: z.array(z.object({ sku: z.string(), buyer: z.object({ email: z.email(says('email')) }) })),
  pay: z.union([z.object({ card: z.string() }), z.object({ iban: z.string() })], says('pay')),
});

/** What was thrown, and every member of its document but the three the request gives it. */
const TRANSLATIONS: [name: string, thrown: unknown, document: Record<string, unknown>][] = [
  [
    'a refused DTO, each nested field by its path and a union by its own',
    refusedBy(order, { lines: [{ sku: 'a', buyer: { email: 'nope' } }], pay: {} }),
    validation([
      { name: 'lines.0.buyer.email', reason: 'email' },
      { name: 'pay', reason: 'pay' },
    ]),
  ],
  [
    'a refused DTO whose issue is about the whole input',
    refusedBy(z.object({}, says('not an object')), 'text'),
    validation([{ name: '(root)', reason: 'not an object' }]),
  ],
  [
    'a catalog 4xx with nothing about this occurrence',
    new AppError(NOT_FOUND),
    {
      type: 'https://oppenheimer.dev/errors#thing_001',
      title: 'No such thing',
      status: 404,
      code: 'THING_001',
    },
  ],
  [
    'a catalog 4xx with a detail, and extensions that may not claim a member the API owns',
    new AppError(LIMITED, {
      detail: 'Try later',
      extensions: { quota: 5, status: 200, instance: '/spoofed', timestamp: 'never' },
      retryAfterSeconds: 9,
    }),
    {
      quota: 5,
      type: 'https://oppenheimer.dev/errors#thing_002',
      title: 'Slow down',
      status: 429,
      detail: 'Try later',
      code: 'THING_002',
    },
  ],
  [
    'a catalog entry that names its own type',
    new AppError(DOCUMENTED_ELSEWHERE),
    {
      type: 'https://vendor.test/problems/gone',
      title: 'No such thing',
      status: 404,
      code: 'THING_001',
    },
  ],
  [
    'a catalog 5xx, whose curated words are safe but not its cause',
    new AppError(DOWN, { detail: 'Vendor timed out', cause: new Error('hunter2') }),
    {
      type: 'https://oppenheimer.dev/errors#thing_003',
      title: 'Vendor is down',
      status: 503,
      detail: 'Vendor timed out',
      code: 'THING_003',
    },
  ],
  [
    'a route that does not exist',
    new RouteNotFoundException('Cannot GET /nowhere'),
    { type: 'about:blank', title: 'Not Found', status: 404, detail: 'Cannot GET /nowhere' },
  ],
  [
    'a framework exception whose body is text',
    new HttpException('Too old', 410),
    { type: 'about:blank', title: 'Gone', status: 410, detail: 'Too old' },
  ],
  [
    'a framework exception with a list of messages, not all of them text',
    new BadRequestException({ message: ['name required', 7] }),
    {
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'name required; 7',
      invalidParams: [
        { name: '(body)', reason: 'name required' },
        { name: '(body)', reason: '7' },
      ],
    },
  ],
  [
    'a framework exception with an empty list of messages',
    new BadRequestException({ message: [] }),
    { type: 'about:blank', title: 'Bad Request', status: 400 },
  ],
  [
    'a framework exception that only names its error',
    new HttpException({ error: 'Conflicting edit', code: 'NOT_OURS' }, 409),
    { type: 'about:blank', title: 'Conflict', status: 409, detail: 'Conflicting edit' },
  ],
  [
    'a framework exception whose body says nothing readable',
    new HttpException({ message: 12, error: null }, 422),
    { type: 'about:blank', title: 'Unprocessable Entity', status: 422 },
  ],
  [
    'a status HTTP has no phrase for',
    new HttpException('Custom', 499),
    { type: 'about:blank', title: 'Error', status: 499, detail: 'Custom' },
  ],
  [
    'a framework 5xx, by its status alone',
    new ServiceUnavailableException('hunter2'),
    internal(503, 'Service Unavailable'),
  ],
  [
    'a domain exception below 500',
    new ConflictException('Already exists'),
    {
      type: 'https://oppenheimer.dev/errors#generic_conflict',
      title: 'Conflict',
      status: 409,
      detail: 'Already exists',
      code: 'GENERIC.CONFLICT',
    },
  ],
  ['a domain exception at 500', new BrokenInvariantException('hunter2'), internal()],
  [
    'a middleware refusal marked safe to show',
    httpError(415, true),
    {
      type: 'about:blank',
      title: 'Unsupported Media Type',
      status: 415,
      detail: 'said by the middleware',
    },
  ],
  ['a middleware refusal not marked so', httpError(415, false), internal()],
  ['a middleware error past the client range', httpError(500, true), internal()],
  ['a middleware error under the client range', httpError(302, true), internal()],
  ['an unforeseen error', new TypeError('hunter2'), internal()],
  ['text', 'hunter2', internal()],
  ['nothing', undefined, internal()],
  ['null', null, internal()],
  ['an object shaped like an answer', { status: 404, message: 'hunter2' }, internal()],
  ['an object nothing can read', Object.create(null), internal()],
];

/** The headers and the document the client got for `thrown`. */
function answer(filter: AllExceptionsFilter, thrown: unknown) {
  const json = vi.fn<(document: ProblemDetails) => void>();
  const status = vi.fn(() => ({ contentType: () => ({ json }) }));
  const request = new IncomingMessage(new Socket());
  const response = Object.assign(new ServerResponse(request), { status });
  const host = new ExecutionContextHost([{ originalUrl: INSTANCE }, response]);
  RequestContextService.run({ correlationId: CORRELATION_ID }, () => filter.catch(thrown, host));
  expect(json).toHaveBeenCalledTimes(1);
  return {
    document: json.mock.calls[0][0],
    status: status.mock.calls[0],
    retryAfter: response.getHeader('Retry-After'),
  };
}

describe('the problem document of a failure', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date'] });
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each(TRANSLATIONS)('translates %s', (_name, thrown, document) => {
    const filter = new AllExceptionsFilter();
    const { status, document: sent } = answer(filter, thrown);

    expect(sent).toStrictEqual({
      ...document,
      instance: INSTANCE,
      correlationId: CORRELATION_ID,
      timestamp: NOW,
    });
    expect(status).toEqual([document.status]);
    // Middleware outside Nest writes the document itself, with what it knows of the request.
    expect(filter.toProblemDetails(thrown)).toStrictEqual({ ...document, timestamp: NOW });
  });

  // `catch` unwraps the pipe's exception before it logs and reports; a caller
  // that translates one directly keeps the pipe's own 400.
  it('answers for what a schema threw in a request, and for the pipe when asked directly', () => {
    const filter = new AllExceptionsFilter();
    const wrapped = new ZodValidationException(new TypeError('hunter2'));

    expect(answer(filter, wrapped).document).toMatchObject(internal());
    expect(answer(filter, new ZodValidationException(undefined)).document).toMatchObject({
      title: 'Bad Request',
      detail: 'Validation failed',
    });
    expect(filter.toProblemDetails(wrapped)).toStrictEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'Validation failed',
      timestamp: NOW,
    });
  });

  it.each([
    ['whole seconds', 30, '30'],
    ['a fraction, rounded up', 0.2, '1'],
    ['zero', 0, undefined],
    ['a wait already over', -5, undefined],
    ['no number', Number.NaN, undefined],
    ['no end', Number.POSITIVE_INFINITY, undefined],
    ['nothing', undefined, undefined],
  ])('sends Retry-After only for a wait a client can use: %s', (_name, seconds, header) => {
    const limited = new AppError(LIMITED, { retryAfterSeconds: seconds });
    const { retryAfter, document } = answer(new AllExceptionsFilter(), limited);

    expect(retryAfter).toBe(header);
    expect(document).not.toHaveProperty('retryAfterSeconds');
  });

  it('points every coded type at the configured reference, and no other', () => {
    const filter = new AllExceptionsFilter(
      new ConfigService({ 'app.errorTypeBaseUrl': 'https://errors.acme.test/catalog/#' }),
    );
    const typeOf = (thrown: unknown) => filter.toProblemDetails(thrown).type;

    expect(typeOf(refusedBy(z.string(), 1))).toBe(
      'https://errors.acme.test/catalog#validation_failed',
    );
    expect(typeOf(new AppError(NOT_FOUND))).toBe('https://errors.acme.test/catalog#thing_001');
    expect(typeOf(new ArgumentInvalidException('Bad'))).toBe(
      'https://errors.acme.test/catalog#generic_argument_invalid',
    );
    expect(typeOf(new AppError(DOCUMENTED_ELSEWHERE))).toBe('https://vendor.test/problems/gone');
    expect(typeOf(new RouteNotFoundException())).toBe('about:blank');
    expect(typeOf(new Error('boom'))).toBe('about:blank');
  });
});
