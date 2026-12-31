import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  boundLogText,
  LOGGED_STACK_MAX,
  loggedStack,
  RequestContextService,
} from '@oppenheimer/backend-ddd/domain';
import { ErrorReporter } from '@oppenheimer/backend-error-reporting';
import type { Request, Response } from 'express';
import { AppError } from '../errors/app.error';
import {
  DEFAULT_ERROR_TYPE_BASE_URL,
  PROBLEM_JSON_CONTENT_TYPE,
  type ProblemDetails,
} from '../errors/problem-details';
import { recordErrorCode, recordFailureLogged } from '../logging/pino-http-options';
import { errorReportOf } from './error-report';
import { problemDetailsOf, unwrapParseFailure } from './problem-details-of';
import { requestFailedLog } from './request-failed.log';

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
 * than our code. One a person's own machine caused (`reported: false`) stays in
 * the log alone. A 4xx is logged only when a system we do not run refused the
 * call: its words are left out of the answer, so this line is where they are.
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

    const said = exception instanceof AppError ? exception.upstreamMessage : undefined;
    if (problem.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(requestFailedLog(problem, request, said), stackOf(exception));
      recordFailureLogged(response);
      const reported = !(exception instanceof AppError) || exception.reported;
      if (reported && this.reporter?.enabled) {
        this.reporter.capture(exception, errorReportOf(exception, problem, request));
      }
    } else if (said) {
      this.logger.warn(requestFailedLog(problem, request, said));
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
    return problemDetailsOf(exception, this.typeBaseUrl, context);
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
