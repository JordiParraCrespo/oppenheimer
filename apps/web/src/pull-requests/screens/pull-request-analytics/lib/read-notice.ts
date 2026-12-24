import type { ReadRefusal, UnreadableRepository } from '@oppenheimer/frontend-consumer';
import type { ToastKey } from '@oppenheimer/frontend-web';

/** One sentence per refusal, so the toast says what GitHub did rather than listing nouns. */
const SAID: Record<ReadRefusal, ToastKey> = {
  rate_limited: 'pullRequestsSlowedDown',
  forbidden: 'pullRequestsRefused',
  not_found: 'pullRequestsGone',
  failed: 'pullRequestsUnanswered',
};

/**
 * The one notice for what a read could not show. Checks refused for want of
 * access is the exception that earns its own wording: it is the one gap a
 * reader can close, by granting the App its permissions.
 */
export function readNoticeOf(gaps: readonly UnreadableRepository[]): ToastKey {
  if (gaps.some((gap) => gap.what === 'checks' && gap.refusal === 'forbidden')) {
    return 'pullRequestsChecksPermission';
  }
  const [only, ...others] = new Set(gaps.map((gap) => gap.refusal));
  return only && others.length === 0 ? SAID[only] : 'pullRequestsIncomplete';
}
