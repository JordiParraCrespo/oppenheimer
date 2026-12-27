import type { UnreadableRepository } from '@oppenheimer/frontend-consumer';
import { useOncePer } from '@oppenheimer/frontend-core/react';
import { notifyNotice } from '@oppenheimer/frontend-web';
import { readNoticeOf } from '../lib/read-notice';

/**
 * What a read could not show, said once (#244). A gap is not the reader's to
 * answer — the rows are drawn and a part of them will be there on the next
 * read — so it passes as one notice rather than standing on the page as a
 * callout per repository, part and refusal, which is a column of near-identical
 * sentences the moment GitHub throttles one account. The same gaps read again
 * say nothing; gaps that closed and came back are said again.
 */
export function useReadNotices(unreadable: readonly UnreadableRepository[] | undefined): void {
  const gaps = unreadable ?? [];
  const signature = gaps
    .map((gap) => `${gap.what}|${gap.refusal}`)
    .sort()
    .join(',');
  useOncePer(signature || null, () => notifyNotice(readNoticeOf(gaps)));
}
