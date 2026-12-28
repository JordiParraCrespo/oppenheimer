import { inboxDeckAnswer, useIsMobile } from '@oppenheimer/design-system-web';
import type { InboxItem } from '@oppenheimer/frontend-consumer';
import type { RefObject } from 'react';
import { useInboxKeys } from '../../../../hooks/use-inbox-keys';
import type { useInboxListing } from '../../../../hooks/use-inbox-listing';
import type { useInboxMarks } from '../../../../hooks/use-inbox-marks';
import { useFollowNext } from '../../../../hooks/use-inbox-visit';
import { useInboxDeck } from './use-inbox-deck';

/**
 * Going through the deck, from the dock, a swipe or the keys. Done (the dock,
 * E, a swipe right) sends the card off and moves on to the item after it;
 * answering it on the card does too, once the answer lands (`currentItem`
 * follows `following`). Previous and Next (K and J, the arrows, a swipe left)
 * go through the stack, around its ends, without putting anything away, and
 * 1–9 press the card's numbered answers in `deck`.
 */
export function useDeckMoves({
  item,
  open,
  search,
  marks,
  deck,
}: Pick<ReturnType<typeof useInboxListing>, 'open' | 'search'> & {
  item: InboxItem | null;
  marks: ReturnType<typeof useInboxMarks>;
  deck: RefObject<HTMLElement | null>;
}) {
  const { leaving, putAway } = useInboxDeck(item?.key ?? null);
  const index = item ? open.indexOf(item) : -1;
  const next = index >= 0 ? (open[index + 1]?.key ?? null) : null;
  const previous = index > 0 ? (open[index - 1]?.key ?? null) : null;
  useFollowNext(item?.key ?? null, next);

  const done = () => {
    if (!item) return;
    putAway(item.key, 'right', () => {
      // At the end of the stack the address keeps naming the item: on a phone
      // the deck stays open, to say it is clear or show a write that failed.
      search.advance(next ?? item.key);
      marks.apply('done', item);
    });
  };
  const toNext = () => search.advance(next ?? open[0]?.key ?? null);
  const toPrevious = () => search.advance(previous ?? open.at(-1)?.key ?? null);
  // Swiped left, the card goes off and the next comes up; this one stays.
  const swipeNext = () => {
    if (!item) return;
    putAway(item.key, 'left', toNext);
  };
  // On a phone the deck is hidden until an item is opened: no key acts on a
  // card the reader cannot see.
  const phone = useIsMobile();
  const shown = !phone || search.item !== null;
  useInboxKeys(
    item && shown
      ? {
          onDone: done,
          onNext: toNext,
          onPrevious: toPrevious,
          onAnswer: (n) => {
            // A card on its way out takes no answer.
            if (leaving) return false;
            const answer = inboxDeckAnswer(deck.current, n);
            answer?.click();
            return answer !== null;
          },
        }
      : null,
  );

  return { index, leaving, done, toNext, toPrevious, swipeNext };
}
