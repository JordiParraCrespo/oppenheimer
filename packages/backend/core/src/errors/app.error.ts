import { HttpException } from '@nestjs/common';
import { type ErrorDefinition } from '@oppenheimer/backend-ddd/domain';

export type { ErrorDefinition };

export interface AppErrorOptions {
  /**
   * Explanation specific to *this* occurrence (RFC 7807 `detail`). The
   * catalog's message stays the problem `title`, so put ids, counts and
   * anything else that varies between occurrences here.
   */
  detail?: string;
  /**
   * The words of a system we do not run, when it refused the call. Never
   * serialised to the client, whose `detail` is our own sentence: they are
   * logged, and read by a caller that can act on them (a bot's tool).
   */
  upstreamMessage?: string;
  /** Extra members merged into the problem document (RFC 7807 §3.2). */
  extensions?: Record<string, unknown>;
  /** The underlying error, kept for logs — never serialised to the client. */
  cause?: unknown;
  /**
   * Seconds until the request may succeed, sent as `Retry-After`. Set by
   * `upstreamRateLimited`; the filter reads this field and nothing else.
   */
  retryAfterSeconds?: number;
  /** `false` when this occurrence of a reported code is not to be reported (`ErrorDefinition.reported`). */
  reported?: false;
}

/**
 * An error from a module's catalog, rendered as an RFC 7807 problem document
 * by `AllExceptionsFilter`.
 *
 * ```ts
 * throw new AppError(UserErrors.NOT_FOUND, { detail: `No user with id ${id}` });
 * ```
 */
export class AppError extends HttpException {
  public readonly code: string;
  /** Stable summary of the problem type — the catalog message. */
  public readonly title: string;
  public readonly detail?: string;
  /** What the system we called said, never serialised to the client. */
  public readonly upstreamMessage?: string;
  /** Explicit problem type URI, when the catalog entry overrides the default. */
  public readonly type?: string;
  public readonly extensions: Record<string, unknown>;
  /** Seconds until the request may succeed, sent as `Retry-After` when set. */
  public readonly retryAfterSeconds?: number;
  /** Whether a `5xx` of this error is reported; it is logged either way. */
  public readonly reported: boolean;

  constructor(error: ErrorDefinition, options: AppErrorOptions = {}) {
    super(
      {
        code: error.code,
        message: error.message,
        ...(options.detail && { detail: options.detail }),
      },
      error.httpStatus,
      { cause: options.cause instanceof Error ? options.cause : undefined },
    );
    this.code = error.code;
    this.title = error.message;
    this.detail = options.detail;
    this.upstreamMessage = options.upstreamMessage;
    this.type = error.type;
    this.extensions = options.extensions ?? {};
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.reported = options.reported ?? error.reported ?? true;
  }
}
