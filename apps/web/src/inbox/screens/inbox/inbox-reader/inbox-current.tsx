import {
  IconButton,
  InboxClear,
  InboxDeck,
  InboxDock,
  InboxToolbar,
  useIsMobile,
  useNow,
} from '@oppenheimer/design-system-web';
import { ChevronLeft } from '@oppenheimer/design-system-web/icons';
import { waitsOnAnswer } from '@oppenheimer/frontend-consumer';
import { useSessions } from '@oppenheimer/frontend-consumer/react';
import { formatAge } from '@oppenheimer/frontend-web';
import { Duration, Time } from '@oppenheimer/shared/time';
import { Link } from '@tanstack/react-router';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useInboxListing } from '../../../hooks/use-inbox-listing';
import { useInboxMarks } from '../../../hooks/use-inbox-marks';
import { useMarkRead } from '../../../hooks/use-inbox-read';
import { inboxCopy, inboxFrom } from '../../../lib/inbox-copy';
import { useDeckMoves } from './hooks/use-deck-moves';
import { InboxDeckAlerts } from './inbox-deck-alerts';
import { InboxItemMessage } from './inbox-item-message/inbox-item-message';
import { InboxPaneBar } from './inbox-pane-bar';
import { inboxCardKey } from './lib/inbox-card-key';

/**
 * The deck: a bar with the item's place in the list and how much of the visit
 * is cleared; under it the item as a card on the stack of what is left, with
 * only its answers, numbered; under that the dock, Previous, Done and Next —
 * or "You're all caught up". It takes its item from the same list the column
 * draws, under the same filter and search, and showing it marks it read.
 *
 * Going through the deck is `useDeckMoves`. Every card has Done, and Done only
 * marks this occurrence: on a card whose source waits on an answer
 * (`waitsOnAnswer`) the dock says the agent keeps waiting.
 */
export function InboxCurrent() {
  const { t } = useTranslation();
  const now = useNow(60_000);
  const { inbox, search, open, visit, current: item } = useInboxListing(now);
  const marks = useInboxMarks();
  const { data: running } = useSessions({
    select: (rows) => rows.filter((session) => session.isLive).length,
  });
  const deck = useRef<HTMLDivElement>(null);
  const { index, leaving, ...moves } = useDeckMoves({ item, open, search, marks, deck });
  const phone = useIsMobile();

  const copy = item ? inboxCopy(item, t) : null;
  useMarkRead(item?.key ?? null, search.item !== null);

  const pending = item ? waitsOnAnswer(item) : null;

  const back = (
    <IconButton
      className="md:hidden"
      aria-label={t('inbox.pane.back')}
      render={<Link to="/inbox" search={(previous) => ({ ...previous, item: undefined })} />}
    >
      <ChevronLeft />
    </IconButton>
  );
  const projectName = (id: string) => inbox.projects.find((project) => project.id === id)?.name;
  const cleared = visit.cleared.length;
  const progress = cleared ? cleared / (cleared + inbox.open.length) : undefined;
  const errors = <InboxDeckAlerts error={inbox.error} marks={marks} />;

  if (!item || !copy) {
    const still = running
      ? t('inbox.pane.clearRunning', { count: running })
      : t('inbox.pane.clear');
    return (
      <>
        <InboxPaneBar />
        {/* On a phone the list stays hidden while the address names an item,
            so the way back to it outlives the last item leaving. */}
        {search.item !== null ? (
          <InboxToolbar aria-label={t('inbox.pane.toolbar')} className="md:hidden">
            {back}
          </InboxToolbar>
        ) : null}
        {errors}
        <InboxClear title={t('inbox.pane.clearTitle')}>
          {cleared ? `${t('inbox.pane.cleared', { count: cleared })} ${still}` : still}
        </InboxClear>
      </>
    );
  }

  const from = inboxFrom(item, copy.source, projectName);
  // "6m ago", but "now" alone for what came in this minute.
  const age =
    Time.fromEpochMilliseconds(now)
      .since(Time.fromDate(item.since))
      .compareTo(Duration.minutes(1)) < 0
      ? formatAge(item.since, now, t)
      : t('inbox.pane.ago', { age: formatAge(item.since, now, t) });
  const several = open.length > 1;
  const position = t('inbox.pane.position', { n: index + 1, total: open.length });
  return (
    <>
      {/* One place on screen: the page bar's from 768px, the toolbar's on a phone. */}
      {phone ? (
        <InboxToolbar aria-label={t('inbox.pane.toolbar')} position={position} progress={progress}>
          {back}
        </InboxToolbar>
      ) : (
        <InboxPaneBar position={position} progress={progress} />
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {errors}
        {/* Keyed by the item (`inboxCardKey`): the next card starts with no
            drag, tilt or stamp left on it, whether or not the last one left
            with an animation. */}
        <InboxDeck
          key={inboxCardKey(item)}
          ref={deck}
          behind={open.length - 1}
          leaving={leaving}
          onSwipe={(direction) => (direction === 'right' ? moves.done() : moves.swipeNext())}
          swipeLabels={{
            right: t('inbox.dock.done'),
            left: several ? t('inbox.dock.next') : undefined,
          }}
        >
          <InboxItemMessage item={item} copy={copy} from={from} age={age} />
        </InboxDeck>
        <InboxDock
          aria-label={t('inbox.dock.label')}
          previous={{
            label: t('inbox.dock.previous'),
            keyHint: 'K',
            onClick: moves.toPrevious,
            disabled: !several,
          }}
          next={{
            label: t('inbox.dock.next'),
            keyHint: 'J',
            onClick: moves.toNext,
            disabled: !several,
          }}
          done={{
            label: t('inbox.dock.done'),
            keyHint: 'E',
            onClick: moves.done,
            disabled: !!leaving,
          }}
          note={pending ? t(`inbox.dock.stillWaiting.${pending}`) : undefined}
        />
      </div>
    </>
  );
}
