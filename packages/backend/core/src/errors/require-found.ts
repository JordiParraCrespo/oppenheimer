import type { AppErrorOptions } from './app.error';
import { type AppErrorSource, appErrorOf } from './named-error-class';

/**
 * What `requireFound` accepts: an `Option` from `oxide.ts`, typed by its shape
 * so this package does not depend on it.
 */
export interface Maybe<T> {
  isNone(): boolean;
  unwrap(): T;
}

/**
 * The value a lookup found, or the error for its absence: the named class of a
 * catalog entry, or the entry itself, raised as a plain `AppError`, when the
 * entry belongs to another module and so has no class here:
 *
 * ```ts
 * const automation = requireFound(found, AutomationNotFoundError);
 * const user = requireFound(foundUser, UserErrors.NOT_FOUND);
 * ```
 *
 * The error is built from exactly what it is given, so the problem document is
 * the one a hand-written `if (found.isNone()) throw …` produced.
 */
export function requireFound<T>(
  found: Maybe<T>,
  error: AppErrorSource,
  options?: AppErrorOptions,
): T {
  if (found.isNone()) throw appErrorOf(error, options);
  return found.unwrap();
}
