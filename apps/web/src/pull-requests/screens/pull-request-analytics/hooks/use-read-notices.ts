import type { UnreadableRepository } from '@oppenheimer/frontend-consumer';
import { notifyNotice } from '@oppenheimer/frontend-web';
import { useEffect, useRef } from 'react';
import { readNoticeOf } from '../lib/read-notice';

/**
 * What a read could not show, said once (#244). A gap is not the reader's to
 * answer — the rows are drawn and a part of them will be there on the next
 * read — so it passes as one notice rather than standing on the page as a
 * callout per repository, part and refusal, which is a column of near-identical
 * sentences the moment GitHub throttles one account.
 */
export function useReadNotices(unreadable: readonly UnreadableRepository[] | undefined): void {
  // The effect synchronises with the toaster, which lives outside React's tree;
  // the ref keeps one answer from being said twice as the query settles.
  const said = useRef<string | null>(null);
  useEffect(() => {
    const gaps = unreadable ?? [];
    const signature = gaps
      .map((gap) => `${gap.what}|${gap.refusal}`)
      .sort()
      .join(',');
    if (signature === said.current) return;
    said.current = signature;
    if (gaps.length === 0) return;
    notifyNotice(readNoticeOf(gaps));
  }, [unreadable]);
}
