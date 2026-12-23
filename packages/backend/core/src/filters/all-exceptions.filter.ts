import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  boundLogText,
  ExceptionBase,
  LOGGED_STACK_MAX,
  loggedStack,
  RequestContextService,
} from '@oppenheimer/backend-ddd/domain';
import { ErrorReporter } from '@oppenheimer/backend-error-reporting';
import type { Request, Response } from 'express';
import { ZodValidationException } from 'nestjs-zod';
import { ZodError } from 'zod';
import { AppError } from '../errors/app.error';
import {
  buildProblemDetails,
  DEFAULT_ERROR_TYPE_BASE_URL,
  type InvalidParam,
  PROBLEM_JSON_CONTENT_TYPE,
  type ProblemDetails,
  problemTypeFor,
  titleForStatus,
} from '../errors/problem-details';
import { recordErrorCode, recordFailureLogged } from '../logging/pino-http-options';
import { errorReportOf } from './error-report';
import { requestFailedLog } from './request-failed.log';

/** What a 5xx tells the client. Anything more would leak internals. */
const INTERNAL_ERROR_DETAIL =
  'An unexpected error occurred. Quote the correlation id when reporting it.';

/**
 * Translates every exception into an RFC 7807 problem document served as
 * `application/problem+json`.
 *
 * @see https://datatracker.ietf.org/doc/html/rfc7807
 *
 * The five standard members are always present or deliberately omitted:
 * `type` (the catalog entry, or `about:blank` when the status says it all),
 * `title` (stable per problem type), `status`, `detail` (specific to this
 * occurrence) and `instance` (the request path). `code`, `correlationId`,
 * `timestamp` and `invalidParams` are extension members.
 *
 * 5xx responses never carry the underlying message — the correlation id is
 * what ties the client's report back to the logged stack trace.
 *
 * Every 5xx is logged here, once, with its stack; the request's own line then
 * only says how it completed. It is also reported (`ErrorReporter`): one we did
 * not foresee as an error, a curated one (an `AppError`, a framework 503) as a
 * warning grouped by its code, since its cause is usually a dependency rather
 * than our code.
 */
@Injectable()
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);
  private readonly typeBaseUrl: string;

  constructor(
    @Optional() configService?: ConfigService,
    @Optional() private readonly reporter?: ErrorReporter,
  ) {
    this.typeBaseUrl =
      configService?.get<string>('app.errorTypeBaseUrl') ?? DEFAULT_ERROR_TYPE_BASE_URL;
  }

  catch(thrown: unknown, host: ArgumentsHost) {
    const exception = unwrapParseFailure(thrown);
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const problem = this.toProblemDetails(exception, {
      instance: request?.originalUrl ?? request?.url,
      correlationId: RequestContextService.getCorrelationId(),
    });

    if (problem.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(requestFailedLog(problem, request), stackOf(exception));
      recordFailureLogged(response);
      if (this.reporter?.enabled) {
        this.reporter.capture(exception, errorReportOf(exception, problem, request));
      }
    }

    recordErrorCode(response, problem.code);

    // A stream that failed partway: there is no document left to send, and
    // trying throws, which brought the same failure back here to be logged and
    // reported again. Cutting the connection tells the client it is incomplete.
    if (response.headersSent) {
      response.statusCode = problem.status;
      response.destroy();
      return;
    }

    const retryAfter = retryAfterOf(exception);
    if (retryAfter !== null) response.setHeader('Retry-After', String(retryAfter));

    response.status(problem.status).contentType(PROBLEM_JSON_CONTENT_TYPE).json(problem);
  }

  toProblemDetails(
    exception: unknown,
    context: { instance?: string; correlationId?: string } = {},
  ): ProblemDetails {
    const rejected = rejectedInputOf(exception);
    if (rejected) {
      return buildProblemDetails(
        {
          status: HttpStatus.BAD_REQUEST,
          type: problemTypeFor('VALIDATION_FAILED', this.typeBaseUrl),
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
          type: exception.type ?? problemTypeFor(exception.code, this.typeBaseUrl),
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
      if (status >= HttpStatus.INTERNAL_SERVER_ERROR) return this.internalProblem(context, status);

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
          type: problemTypeFor(exception.code, this.typeBaseUrl),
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

    return this.internalProblem(context);
  }

  private internalProblem(
    context: { instance?: string; correlationId?: string },
    status: number = HttpStatus.INTERNAL_SERVER_ERROR,
  ): ProblemDetails {
    return buildProblemDetails(
      {
        status,
        title: titleForStatus(status),
        detail: INTERNAL_ERROR_DETAIL,
      },
      context,
    );
  }
}

/** How many causes of an error are logged under it. */
const CAUSES_LOGGED = 3;

/**
 * An error's stack with its causes' under it: a dependency's failure says what
 * it was only there. Each is bounded and kept free of quoted data by
 * `loggedStack`, and a cause already logged ends the list.
 */
function stackOf(exception: unknown): string {
  const logged = new Set<unknown>([exception]);
  const stacks = [loggedStack(exception)];
  let cause = causeOf(exception);
  while (cause && !logged.has(cause) && logged.size <= CAUSES_LOGGED) {
    logged.add(cause);
    stacks.push(`Caused by: ${loggedStack(cause)}`);
    cause = causeOf(cause);
  }
  // The logger cuts the whole at LOGGED_STACK_MAX: a share each keeps a long stack from hiding its causes.
  const share = Math.floor(LOGGED_STACK_MAX / stacks.length) - 1;
  return stacks.map((stack) => boundLogText(stack, share)).join('\n');
}

/** The error `error` was raised from, or null, also when reading it throws: the request is not answered yet. */
function causeOf(error: unknown): Error | null {
  try {
    return error instanceof Error && error.cause instanceof Error ? error.cause : null;
  } catch {
    return null;
  }
}

/**
 * `AppError.retryAfterSeconds`, as a header: a client that reads `Retry-After`
 * waits instead of retrying into the same wall.
 */
function retryAfterOf(exception: unknown): number | null {
  if (!(exception instanceof AppError)) return null;
  const seconds = exception.retryAfterSeconds;
  return seconds !== undefined && Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : null;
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
function unwrapParseFailure(thrown: unknown): unknown {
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
