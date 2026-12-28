import { useErrorMessage, useLatest, useSubscription } from '@oppenheimer/frontend-core/react';
import { createContext, type RefObject, use, useId } from 'react';

/**
 * A section's own Try again, read when the scope's is pressed; `null` for a
 * section that has none (a refetch, which the next poll retries by itself).
 */
export type OfflineRetry = RefObject<(() => void) | undefined> | null;

/** Hand a section's offline failure to the enclosing `OfflineOnce`; returns the release. */
export const OfflineOnceContext = createContext<
  ((id: string, retry: OfflineRetry) => () => void) | null
>(null);

/**
 * `error`, unless it is an offline failure inside an `OfflineOnce`, which
 * then draws it: the section shows what this returns. `retry` is the
 * section's own Try again, run by the scope's.
 */
export function useOfflineOnce<TError>(error: TError, retry?: () => void): TError | null {
  const handOver = use(OfflineOnceContext);
  const resolveError = useErrorMessage();
  const id = useId();
  const latest = useLatest(retry);
  const retries = retry !== undefined;
  const handed =
    handOver !== null && error !== null && error !== undefined && resolveError(error).unreachable;
  // Before paint, so the section's own alert and the scope's never both show.
  useSubscription(
    handed ? `${id}:${retries}` : null,
    () => handOver?.(id, retries ? latest : null),
    { beforePaint: true },
  );
  return handed ? null : error;
}
