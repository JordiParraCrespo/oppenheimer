import { AppError } from '../errors/app.error';
import { type AppErrorSource, appErrorOf } from '../errors/named-error-class';
import { systemClock } from '../time/clock';
import { Time } from '../time/time';

/**
 * The problem an integration answers when a provider's rate limit stops a
 * call: its own catalog code (a `429`), the provider named, and how long to
 * wait, as `AppError.retryAfterSeconds` (which `AllExceptionsFilter` sends as
 * `Retry-After`) and in the body for clients that read it there.
 */
export function upstreamRateLimited(
  error: AppErrorSource,
  options: { system: string; resetAt: Date; detail?: string; now?: Time; cause?: unknown },
): AppError {
  const retryAfterSeconds = Math.max(
    1,
    Math.ceil(
      Time.fromDate(options.resetAt)
        .since(options.now ?? systemClock.now())
        .toSeconds(),
    ),
  );
  return appErrorOf(error, {
    detail:
      options.detail ??
      `${options.system} asked us to slow down; try again in ${retryAfterSeconds} seconds.`,
    cause: options.cause,
    retryAfterSeconds,
    extensions: {
      upstream: options.system,
      retryAfterSeconds,
      resetAt: options.resetAt.toISOString(),
    },
  });
}

/** A provider's rate limit, as a caller reads it back off the problem it raised. */
export interface UpstreamRateLimit {
  /** The system that is limiting calls ("Gmail", "GitHub"). */
  system: string;
  /** When it may be called again. */
  resetAt: Date;
}

/**
 * The rate limit an error carries, when it is one {@link upstreamRateLimited}
 * raised; null for anything else. Whoever calls an integration (a bot's tool,
 * a job) reads a limit here once, whichever system it came from.
 */
export function upstreamRateLimitOf(error: unknown): UpstreamRateLimit | null {
  if (!(error instanceof AppError)) return null;
  const { upstream, resetAt } = error.extensions;
  if (typeof upstream !== 'string' || typeof resetAt !== 'string') return null;
  const at = new Date(resetAt);
  return Number.isNaN(at.getTime()) ? null : { system: upstream, resetAt: at };
}
