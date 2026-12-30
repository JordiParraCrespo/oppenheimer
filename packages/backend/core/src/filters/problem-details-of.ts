import { HttpException, HttpStatus } from '@nestjs/common';
import { ExceptionBase } from '@oppenheimer/backend-ddd/domain';
import { ZodValidationException } from 'nestjs-zod';
import { ZodError } from 'zod';
import { AppError } from '../errors/app.error';
import {
  buildProblemDetails,
  type InvalidParam,
  type ProblemContext,
  type ProblemDetails,
  problemTypeFor,
  titleForStatus,
} from '../errors/problem-details';

/** What a 5xx tells the client. Anything more would leak internals. */
const INTERNAL_ERROR_DETAIL =
  'An unexpected error occurred. Quote the correlation id when reporting it.';

/**
 * The RFC 7807 problem document an exception is answered with. It reads the
 * exception and its arguments and touches no request, response or log: a
 * document without a timestamp in `context` is stamped with the time it is
 * built.
 *
 * Only a catalog error is handed back verbatim at any status. Everything else
 * keeps its message below 500 alone, and only where it was written to be
 * shown; what nobody foresaw is a 500 that says nothing of its cause.
 */
export function problemDetailsOf(
  exception: unknown,
  typeBaseUrl: string,
  context: ProblemContext = {},
): ProblemDetails {
  const rejected = rejectedInputOf(exception);
  if (rejected) {
    return buildProblemDetails(
      {
        status: HttpStatus.BAD_REQUEST,
        type: problemTypeFor('VALIDATION_FAILED', typeBaseUrl),
        title: 'Validation failed',
        detail: 'The request body or query string did not match the expected schema.',
        code: 'VALIDATION_FAILED',
        invalidParams: toInvalidParams(rejected),
      },
      context,
    );
  }

  if (exception instanceof AppError) {
    return buildProblemDetails(
      {
        status: exception.getStatus(),
        type: exception.type ?? problemTypeFor(exception.code, typeBaseUrl),
        title: exception.title,
        detail: exception.detail,
        code: exception.code,
        extensions: exception.extensions,
      },
      context,
    );
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    // A server-side failure keeps its status (a 503 stays a 503) but not its
    // message: only curated catalog errors are safe to hand back verbatim.
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) return internalProblem(context, status);

    const { detail, invalidParams } = readHttpExceptionBody(exception);
    return buildProblemDetails(
      { status, title: titleForStatus(status), detail, invalidParams },
      context,
    );
  }

  // Domain exceptions raised by `@oppenheimer/backend-ddd` carry their own status
  // and code, so they surface as first-class problems instead of a blanket
  // 500 — but only below 5xx, where the message is safe to hand back.
  if (exception instanceof ExceptionBase && exception.httpStatus < 500) {
    return buildProblemDetails(
      {
        status: exception.httpStatus,
        type: problemTypeFor(exception.code, typeBaseUrl),
        title: titleForStatus(exception.httpStatus),
        detail: exception.message,
        code: exception.code,
      },
      context,
    );
  }

  const clientError = exposedClientErrorOf(exception);
  if (clientError) {
    return buildProblemDetails(
      {
        status: clientError.status,
        title: titleForStatus(clientError.status),
        detail: clientError.detail,
      },
      context,
    );
  }

  return internalProblem(context);
}

function internalProblem(
  context: ProblemContext,
  status: number = HttpStatus.INTERNAL_SERVER_ERROR,
): ProblemDetails {
  return buildProblemDetails(
    { status, title: titleForStatus(status), detail: INTERNAL_ERROR_DETAIL },
    context,
  );
}

/** What `http-errors` builds, by the test its own `isHttpError` applies to an error from another copy. */
interface HttpError extends Error {
  status: number;
  statusCode: number;
  expose: boolean;
}

function isHttpError(exception: unknown): exception is HttpError {
  if (!(exception instanceof Error)) return false;
  const { status, statusCode, expose } = exception as Partial<HttpError>;
  return typeof expose === 'boolean' && typeof statusCode === 'number' && status === statusCode;
}

/**
 * A 4xx raised by Node's HTTP middleware before any controller ran, through
 * `http-errors`: body-parser's 413 for a body past its limit, its 415 for a
 * charset or encoding it will not read, its 400 for an aborted or truncated
 * body. Nest maps only body-parser's `SyntaxError`, so without this every
 * other one became a 500 and an error report for what was the client's
 * request. `http-errors` sets `expose` only below 500, where its message is
 * written to be shown.
 */
function exposedClientErrorOf(exception: unknown): { status: number; detail: string } | null {
  if (!isHttpError(exception) || !exception.expose) return null;
  const { status } = exception;
  if (status < HttpStatus.BAD_REQUEST || status >= HttpStatus.INTERNAL_SERVER_ERROR) return null;
  return { status, detail: exception.message };
}

/** The issues of a request its Zod DTO refused, or null for any other exception. */
function rejectedInputOf(exception: unknown): ZodError | null {
  if (!(exception instanceof ZodValidationException)) return null;
  const error = exception.getZodError();
  return error instanceof ZodError ? error : null;
}

/**
 * `ZodValidationPipe` wraps whatever a schema throws, a bug in a `transform`
 * included. Only a `ZodError` is the client's input being refused; anything else
 * is handled as if it had been thrown on its own.
 */
export function unwrapParseFailure(thrown: unknown): unknown {
  if (!(thrown instanceof ZodValidationException) || rejectedInputOf(thrown)) return thrown;
  return thrown.getZodError() ?? thrown;
}

/** Flattens Zod issues into RFC 7807's `invalid-params` shape. */
function toInvalidParams(error: ZodError): InvalidParam[] {
  return error.issues.map((issue) => ({
    name: issue.path.length ? issue.path.join('.') : '(root)',
    reason: issue.message,
  }));
}

/**
 * Pulls a detail (and any field errors) out of a framework `HttpException`.
 * Nest's built-in exceptions use `{ message: string | string[] }`, and
 * class-validator puts one entry per failed field in the array.
 */
function readHttpExceptionBody(exception: HttpException): {
  detail?: string;
  invalidParams?: InvalidParam[];
} {
  const body = exception.getResponse();
  if (typeof body === 'string') return { detail: body };

  const { message, error } = body as { message?: unknown; error?: unknown };

  if (Array.isArray(message)) {
    return {
      detail: message.join('; '),
      invalidParams: message.map((reason) => ({
        name: '(body)',
        reason: String(reason),
      })),
    };
  }
  if (typeof message === 'string') return { detail: message };
  if (typeof error === 'string') return { detail: error };
  return {};
}
